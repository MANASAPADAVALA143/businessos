import React from 'react';
import { createPortal } from 'react-dom';
import { Bot } from 'lucide-react';

export const FloatingChatWidget: React.FC<{
  currentPath: string;
  onNavigate: (path: string) => void;
}> = ({ currentPath, onNavigate }) => {
  if (currentPath === '/app/ai/ask' || currentPath === '/login') return null;

  return createPortal(
    <button
      type="button"
      onClick={() => onNavigate('/app/ai/ask')}
      title="Ask Business OS"
      aria-label="Open Ask Business OS"
      style={{
        position: 'fixed',
        right: 24,
        bottom: 24,
        zIndex: 2147483646,
        width: 58,
        height: 58,
        borderRadius: 9999,
        border: '2px solid #D4AF37',
        cursor: 'pointer',
        background: '#0A1628',
        color: '#D4AF37',
        boxShadow: '0 10px 28px rgba(10, 22, 40, 0.45)',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Bot size={28} strokeWidth={1.75} color="#D4AF37" />
    </button>,
    document.body
  );
};
