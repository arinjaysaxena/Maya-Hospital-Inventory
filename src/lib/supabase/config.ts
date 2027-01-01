/**
 * Reports whether external services are configured. Never pretends a service
 * is connected: missing env → "awaiting_configuration".
 */
export function supabaseConfig(): { url: string; anonKey: string } | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return url && anonKey ? { url, anonKey } : null;
}

export function whatsappConfigured(): boolean {
  return Boolean(process.env.WHATSAPP_PROVIDER === "meta" && process.env.WHATSAPP_API_KEY && process.env.WHATSAPP_PHONE_NUMBER_ID);
}
