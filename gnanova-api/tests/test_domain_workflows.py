from decimal import Decimal
import pytest

from app.api.imports import preview_lead_duplicates
from app.core.csv_safety import build_safe_csv, csv_safe_cell
from app.core.errors import DomainError
from app.core.security import AuthContext
from app.services.agent_tools import (
    TOOL_CATALOG,
    evaluate_three_way_match,
    execute_tool,
    validate_payroll_rows,
)


def test_payroll_validator_flags_all_required_exceptions():
    emp_master = {
        "EMP-001": {"id": "1", "status": "active", "department": "Sales"},
        "EMP-002": {"id": "2", "status": "exited", "department": "Ops"},
        "EMP-003": {"id": "3", "status": "active", "department": "Finance"},
        "EMP-004": {"id": "4", "status": "active", "department": "HR"},
    }
    prev_net = {"EMP-003": Decimal("50000")}
    rows = [
        {"employee_code": "EMP-001", "gross_amount": "60000", "deductions_amount": "5000"},   # valid
        {"employee_code": "EMP-001", "gross_amount": "60000", "deductions_amount": "5000"},   # duplicate
        {"employee_code": "EMP-999", "gross_amount": "40000", "deductions_amount": "0"},      # unknown
        {"employee_code": "EMP-002", "gross_amount": "30000", "deductions_amount": "2000"},   # inactive
        {"employee_code": "EMP-003", "gross_amount": "80000", "deductions_amount": "0"},      # >25% variance
        {"employee_code": "EMP-004", "gross_amount": "45000", "deductions_amount": "-1000"},  # negative deduction
    ]

    result = validate_payroll_rows(rows, emp_master, previous_month_net=prev_net)
    codes = {e["code"] for e in result["exceptions"]}
    assert "DUPLICATE_EMPLOYEE" in codes
    assert "EMPLOYEE_NOT_FOUND" in codes
    assert "INACTIVE_EMPLOYEE" in codes
    assert "UNUSUAL_VARIANCE" in codes
    assert "NEGATIVE_DEDUCTION" in codes
    assert result["can_hand_off_to_finance"] is False
    assert result["journal_draft"]["payment_executed"] is False
    assert result["journal_draft"]["balanced"] is True
    assert result["summary"]["department_costs"] == {"Sales": "60000"}


def test_payroll_validator_clean_batch_produces_balanced_journal_draft():
    emp_master = {
        "EMP-001": {"id": "1", "status": "active", "department": "Sales"},
        "EMP-002": {"id": "2", "status": "active", "department": "Finance"},
    }
    rows = [
        {"employee_code": "EMP-001", "gross_amount": "100000", "deductions_amount": "12000"},
        {"employee_code": "EMP-002", "gross_amount": "80000", "deductions_amount": "8000"},
    ]
    result = validate_payroll_rows(rows, emp_master)
    assert result["exception_count"] == 0
    assert result["can_hand_off_to_finance"] is True
    assert result["summary"]["total_gross"] == "180000"
    assert result["summary"]["total_deductions"] == "20000"
    assert result["summary"]["total_net"] == "160000"
    assert result["journal_draft"]["balanced"] is True


def test_three_way_match_detects_exact_and_variance():
    matched = evaluate_three_way_match(Decimal("100000"), Decimal("100000"), Decimal("100000"))
    assert matched["match_status"] == "matched"
    assert matched["requires_override_approval"] is False

    mismatch = evaluate_three_way_match(Decimal("518000"), Decimal("490000"), Decimal("548500"))
    assert mismatch["match_status"] == "variance_flagged"
    assert mismatch["variance_vs_po"] == "30500"
    assert mismatch["requires_override_approval"] is True


def test_csv_formula_injection_is_neutralized():
    assert csv_safe_cell("=CMD|'/C calc'!A0") == "'=CMD|'/C calc'!A0"
    assert csv_safe_cell("+1+1") == "'+1+1"
    assert csv_safe_cell("@SUM(A1:A2)") == "'@SUM(A1:A2)"
    assert csv_safe_cell("Normal Value") == "Normal Value"
    csv_out = build_safe_csv(["name", "note"], [["Acme", "=HYPERLINK('http://evil')"]])
    assert "'=HYPERLINK" in csv_out


def test_lead_import_preview_flags_duplicates_and_invalid_rows():
    preview = preview_lead_duplicates(
        [
            {"company_name": "Fresh Co", "contact_name": "Asha", "email": "asha@fresh.example", "estimated_value": 50000},
            {"company_name": "Dup Email Co", "contact_name": "Bob", "email": "EXISTING@demo.example", "estimated_value": 20000},
            {"company_name": "Existing Traders", "contact_name": "Cara", "email": "cara@new.example", "estimated_value": 10000},
            {"company_name": "Bad Row", "contact_name": "", "email": "bad@x.example", "estimated_value": 100},
        ],
        existing_emails={"existing@demo.example"},
        existing_companies={"existing traders"},
    )
    assert preview["valid_count"] == 1
    assert preview["duplicate_count"] == 2
    assert preview["invalid_count"] == 1


def test_agent_tool_catalog_forbids_arbitrary_sql_and_shell():
    names = {t.name.lower() for t in TOOL_CATALOG}
    forbidden_tokens = ("sql", "shell", "bash", "exec", "drop", "delete")
    for n in names:
        assert not any(tok in n for tok in forbidden_tokens), f"Forbidden tool found: {n}"


async def test_agent_tool_blocks_unauthorized_user_and_unknown_tool():
    ctx = AuthContext(user_id="u1", email="u1@example.com", access_token="tok", tenant_id="t1", is_owner=False, permissions={"sales.read"})
    with pytest.raises(DomainError) as exc1:
        await execute_tool("hr.validate_payroll_batch", ctx)
    assert exc1.value.code == "PERMISSION_DENIED"

    with pytest.raises(DomainError) as exc2:
        await execute_tool("execute_sql", ctx)
    assert exc2.value.code == "UNKNOWN_TOOL"
