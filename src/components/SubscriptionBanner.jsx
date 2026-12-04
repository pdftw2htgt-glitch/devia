// src/components/SubscriptionBanner.jsx
// Bandeau en haut de l'app si abonnement expire ou problemes

import React from "react";

// Mon compte sur le site : c est la que s achetent la maintenance et la mise a niveau.
const URL_COMPTE = "https://devia-site.fr/compte";

export default function SubscriptionBanner({ license }) {
  if (!license || license.status !== "ok") return null;

  // Cas 1 : abonnement expire
  if (!license.subscription_valid && license.subscription_status !== "none") {
    return (
      <div style={styles.warning}>
        <strong>Abonnement de maintenance expire</strong>
        {" "}&mdash; Tu utilises la version {license.max_version}.
        Les corrections restent incluses ; reprends la maintenance pour recevoir les nouvelles fonctionnalites.
        {license.has_updates_available ? (
          <>
            {" "}La version {license.latest_version} est sortie : tu peux aussi l&apos;acheter en mise a niveau dans{" "}
            <a href={URL_COMPTE} target="_blank" rel="noopener noreferrer" style={styles.lien}>ton compte</a>.
          </>
        ) : null}
      </div>
    );
  }

  // Cas 2 : jamais eu d'abonnement, mais une nouvelle version existe
  if (license.subscription_status === "none" && license.has_updates_available) {
    return (
      <div style={styles.info}>
        Une nouvelle version de DEVIA est disponible (v{license.latest_version}).
        Pour l&apos;avoir : souscris a la maintenance ou achete la mise a niveau dans{" "}
        <a href={URL_COMPTE} target="_blank" rel="noopener noreferrer" style={styles.lien}>ton compte</a>.
      </div>
    );
  }

  // Cas 3 : tout va bien, pas de bandeau
  return null;
}

const styles = {
  lien: { color: "inherit", textDecoration: "underline", fontWeight: 600 },
  warning: {
    background: "#fff3cd",
    color: "#856404",
    borderBottom: "1px solid #ffeaa7",
    padding: "10px 20px",
    fontSize: "13px",
    textAlign: "center",
    fontFamily: "-apple-system, sans-serif",
  },
  info: {
    background: "#e7f3ff",
    color: "#004085",
    borderBottom: "1px solid #b8daff",
    padding: "10px 20px",
    fontSize: "13px",
    textAlign: "center",
    fontFamily: "-apple-system, sans-serif",
  },
};
