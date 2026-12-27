import React, { Component, type ReactNode } from "react";

// Ecran de secours affiche si l'application plante au rendu: sans lui, le visiteur verrait une page blanche.
// Aucune trace technique n'est montree (elle va dans la console pour le debogage).
export function ErrorFallback() {
  return (
    <div className="page-wrap" role="alert">
      <div className="container not-found">
        <span className="eyebrow"><i /> OUPS</span>
        <h1>Quelque chose<br />s’est <em>mal passé.</em></h1>
        <p>La page n’a pas pu s’afficher. Rechargez-la; si le problème continue, revenez à l’accueil ou contactez HEMIP.</p>
        <div className="hero-actions">
          <button type="button" className="button button--primary" onClick={() => window.location.reload()}>Recharger la page</button>
          <a className="button button--outline" href="/">Retour à l’accueil</a>
        </div>
      </div>
    </div>
  );
}

type Props = { children: ReactNode };
type State = { hasError: boolean };

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error) {
    console.error("[HEMIP] Erreur d'affichage:", error);
  }

  render() {
    return this.state.hasError ? <ErrorFallback /> : this.props.children;
  }
}
