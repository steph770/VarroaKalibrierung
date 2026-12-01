// Einstellungen der App.
// Daten liegen lokal im Browser jedes Geräts; der Austausch läuft über Export-/Import-Dateien
// (z. B. in einem freigegebenen pCloud-Ordner). Eine gemeinsame Supabase-Datenbank ist
// weiterhin möglich: dann useSupabase auf true setzen und Adresse und Schlüssel eintragen.
export const CONFIG = {
  useSupabase: false,    // true = gemeinsame Supabase-Datenbank statt lokalem Speicher
  supabaseUrl: '',
  supabaseAnonKey: '',
  minPxPerMm: 15,        // Mindestauflösung für neue Runs (Pixel pro mm auf der Windel)
};
