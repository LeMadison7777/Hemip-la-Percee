import { describe, expect, it } from "vitest";
import { canHaveSession, studentNeedsApproval } from "./registration-policy.js";

describe("canHaveSession", () => {
  it("accepte uniquement un compte actif au statut ACTIVE", () => {
    expect(canHaveSession({ isActive: true, registrationStatus: "ACTIVE" })).toBe(true);
  });

  it("refuse les comptes en attente d'approbation, d'e-mail ou refuses", () => {
    expect(canHaveSession({ isActive: true, registrationStatus: "PENDING_APPROVAL" })).toBe(false);
    expect(canHaveSession({ isActive: true, registrationStatus: "PENDING_EMAIL" })).toBe(false);
    expect(canHaveSession({ isActive: true, registrationStatus: "REJECTED" })).toBe(false);
  });

  it("refuse un compte desactive meme s'il est ACTIVE", () => {
    expect(canHaveSession({ isActive: false, registrationStatus: "ACTIVE" })).toBe(false);
  });

  it("refuse un compte absent", () => {
    expect(canHaveSession(null)).toBe(false);
    expect(canHaveSession(undefined)).toBe(false);
  });
});

describe("studentNeedsApproval", () => {
  it("exige l'approbation d'un etudiant inconnu de HEMIP", () => {
    expect(studentNeedsApproval(null)).toBe(true);
    expect(studentNeedsApproval(undefined)).toBe(true);
  });

  it("dispense un etudiant prealablement inscrit et actif", () => {
    expect(studentNeedsApproval({ isActive: true, role: "student" })).toBe(false);
  });

  it("n'accorde aucune dispense pour une preinscription inactive ou d'un autre role", () => {
    expect(studentNeedsApproval({ isActive: false, role: "student" })).toBe(true);
    expect(studentNeedsApproval({ isActive: true, role: "teacher" })).toBe(true);
    expect(studentNeedsApproval({ isActive: true, role: "visitor" })).toBe(true);
  });
});
