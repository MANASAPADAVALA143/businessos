export interface AppEnvConfig {
  supabaseUrl: string;
  supabaseAnonKey: string;
  isLiveBackendConfigured: boolean;
  n8n: {
    agentWebhookUrl: string;
    docExtractWebhookUrl: string;
    executeAgentWebhookUrl: string;
    demoWebhookUrl: string;
  };
}

const rawEnv = import.meta.env as Record<string, string | undefined>;

const supabaseUrl = (rawEnv.VITE_SUPABASE_URL || '').trim();
const supabaseAnonKey = (rawEnv.VITE_SUPABASE_ANON_KEY || '').trim();

export const ENV: AppEnvConfig = {
  supabaseUrl,
  supabaseAnonKey,
  isLiveBackendConfigured: Boolean(supabaseUrl && supabaseAnonKey),
  n8n: {
    agentWebhookUrl: (rawEnv.VITE_N8N_AGENT_WEBHOOK_URL || rawEnv.VITE_N8N_AGENT_WEBHOOK || '').trim(),
    docExtractWebhookUrl: (rawEnv.VITE_N8N_DOC_EXTRACT_WEBHOOK_URL || rawEnv.VITE_N8N_DOC_EXTRACT_WEBHOOK || '').trim(),
    executeAgentWebhookUrl: (rawEnv.VITE_N8N_EXECUTE_AGENT_WEBHOOK_URL || rawEnv.VITE_N8N_EXEC_APPROVED_WEBHOOK || '').trim(),
    demoWebhookUrl: (rawEnv.VITE_N8N_DEMO_WEBHOOK_URL || rawEnv.VITE_N8N_DEMO_LEAD_WEBHOOK || '').trim(),
  },
};
