// src/lib/license.js
// Helpers pour interroger l'etat de la licence et activer une cle
// Utilise les fonctions SQL Supabase : check_my_license() et activate_my_license()

import { supabase } from "./supabase.js";

/**
 * Recupere l'etat de la licence de l'utilisateur connecte
 * Retourne un objet avec :
 *  - status : 'unauthenticated' | 'no_license' | 'ok'
 *  - license_key, installed_version, max_version, latest_version
 *  - subscription_status, subscription_type, subscription_expires_at
 *  - subscription_valid (boolean)
 *  - has_updates_available (boolean)
 */
export async function checkMyLicense() {
  const { data, error } = await supabase.rpc("check_my_license");
  if (error) {
    console.error("checkMyLicense error:", error);
    return { status: "error", error: error.message };
  }
  return data;
}

/**
 * Active une cle de licence pour l'utilisateur connecte
 * La cle passe d'orpheline (user_id NULL) a liee au user courant
 */
export async function activateLicense(key) {
  const cleanKey = (key || "").trim().toUpperCase();
  const { data, error } = await supabase.rpc("activate_my_license", {
    p_key: cleanKey,
  });
  if (error) {
    console.error("activateLicense error:", error);
    return { success: false, error: error.message };
  }
  return data;
}

// --- VERSION ACQUISE (Mathis, 30/11/2026) ---
// Une licence ouvre DEVIA a vie, IA comprise, dans la version de son achat (max_version) ;
// la maintenance ajoute les versions publiees pendant qu elle est payee, et la licence les
// garde ensuite (check_my_license dans Supabase). Une NOUVELLE fonctionnalite porte le
// numero de la version qui l apporte :
//   if (fonctionOuverte(license, "1.1.0")) { ...nouveaute... }
// Les corrections de bugs et de securite ne passent JAMAIS par ce verrou : elles sont pour tous.
// Publier une version : scripts/publier_version.sql dans le SQL Editor de Supabase.

// "1.2.0" -> [1, 2, 0], compare nombre par nombre (1.10.0 apres 1.9.0).
export function versionNum(v) {
  const morceaux = String(v || "").replace(/[^0-9.]/g, "").split(".").filter((x) => x.length > 0);
  return morceaux.length > 0 ? morceaux.map((x) => parseInt(x, 10)) : [0];
}

// a est-elle au moins aussi recente que b ?
export function versionAuMoins(a, b) {
  const x = versionNum(a);
  const y = versionNum(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const p = i < x.length ? x[i] : -1;
    const q = i < y.length ? y[i] : -1;
    if (p > q) return true;
    if (p < q) return false;
  }
  return true;
}

// La nouveaute publiee en versionRequise est-elle ouverte pour cette licence ?
export function fonctionOuverte(license, versionRequise) {
  if (license === null || license === undefined) return false;
  if ((license.status === "ok") === false) return false;
  return versionAuMoins(license.max_version, versionRequise);
}
