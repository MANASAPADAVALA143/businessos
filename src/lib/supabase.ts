import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { ENV } from '@/config/env';

export const isLiveBackendConfigured = ENV.isLiveBackendConfigured;

export const supabase: SupabaseClient | null = isLiveBackendConfigured
  ? createClient(ENV.supabaseUrl, ENV.supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export const N8N_WEBHOOKS = {
  agent: ENV.n8n.agentWebhookUrl,
  docExtract: ENV.n8n.docExtractWebhookUrl,
  execApproved: ENV.n8n.executeAgentWebhookUrl,
  demoLead: ENV.n8n.demoWebhookUrl,
};
