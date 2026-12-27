import { renderToStaticMarkup } from "react-dom/server";
import React from "react";
import { describe, expect, it } from "vitest";
import ErrorBoundary, { ErrorFallback } from "./ErrorBoundary";

describe("ErrorBoundary", () => {
  it("passe en mode erreur quand un enfant plante", () => {
    expect(ErrorBoundary.getDerivedStateFromError()).toEqual({ hasError: true });
  });

  it("affiche l'ecran de secours en francais, sans trace technique", () => {
    const html = renderToStaticMarkup(<ErrorFallback />);
    expect(html).toContain('role="alert"');
    expect(html).toContain("Recharger la page");
    expect(html).toContain("Retour à l’accueil");
    expect(html).not.toMatch(/stack|at \w+\.|Error:/i);
  });

  it("rend normalement ses enfants quand tout va bien", () => {
    const html = renderToStaticMarkup(<ErrorBoundary><p>Contenu</p></ErrorBoundary>);
    expect(html).toBe("<p>Contenu</p>");
  });
});
