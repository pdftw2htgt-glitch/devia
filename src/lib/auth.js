// src/lib/auth.js
// Helpers d'authentification Supabase pour DEVIA

import { supabase } from "./supabase.js";

/**
 * Inscription d'un nouvel utilisateur
 * Supabase enverra automatiquement un email de confirmation
 */
// Versions des textes acceptes a l inscription. A CHANGER en meme temps que la date
// « Derniere mise a jour » de la page sur le site (memes valeurs que src/lib/versionsLegales.ts
// du site).
export const VERSION_CGU = "2026-11-21";
export const VERSION_CONFIDENTIALITE = "2026-12-08";

// Preuve du consentement : date et versions acceptees, gardees dans le compte
// (auth.users.raw_user_meta_data).
function consentementInscription() {
  return {
    cgu_version: VERSION_CGU,
    confidentialite_version: VERSION_CONFIDENTIALITE,
    cgu_acceptees_le: new Date().toISOString(),
    cgu_acceptees_depuis: "logiciel",
  };
}

export async function signUp(email, password) {
  const { data, error } = await supabase.auth.signUp({
    email: email.trim().toLowerCase(),
    password: password,
    options: { data: consentementInscription() },
  });
  return { data, error };
}

/**
 * Connexion d'un utilisateur existant
 */
export async function signIn(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password: password,
  });
  return { data, error };
}

/**
 * Deconnexion de l'utilisateur courant
 */
export async function signOut() {
  const { error } = await supabase.auth.signOut();
  return { error };
}

/**
 * Envoi d'un email de reinitialisation de mot de passe
 */
export async function resetPassword(email) {
  const { data, error } = await supabase.auth.resetPasswordForEmail(
    email.trim().toLowerCase(),
    // Sans adresse de retour, Supabase renvoie sur son "Site URL" : c etait DEVIA Stats.
    { redirectTo: window.location.origin }
  );
  return { data, error };
}

/**
 * Recupere l'utilisateur actuellement connecte (ou null)
 */
export async function getCurrentUser() {
  const { data: { user } } = await supabase.auth.getUser();
  return user;
}
