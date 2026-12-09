window.LOCTIV_CONFIG = Object.freeze({
  supabaseUrl: document.querySelector('meta[name="loctiv-supabase-url"]')?.content || "",
  supabaseAnonKey: document.querySelector('meta[name="loctiv-supabase-anon-key"]')?.content || ""
});
