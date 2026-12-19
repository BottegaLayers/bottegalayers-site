// Public client settings. The publishable (anon) key is safe to ship: every table is behind
// Row Level Security and only approved emails can read data. No secrets belong in this file.
window.RADAR_CONFIG = {
  supabaseUrl: "https://YOUR-PROJECT-REF.supabase.co",
  supabaseKey: "YOUR-PUBLISHABLE-KEY",
};
