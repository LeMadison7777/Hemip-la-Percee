// Regles d'acces des inscriptions HEMIP.
// Fonctions pures (aucun acces base de donnees ni reseau) pour pouvoir les tester facilement.

/** Codes renvoyes a la page de connexion (dans l'adresse de retour d'Auth.js, parametre "code"). */
export const PENDING_APPROVAL_CODE = "pending_approval";
export const REGISTRATION_SUBMITTED_CODE = "registration_submitted";

/**
 * Seul un compte actif ET valide (statut ACTIVE) peut ouvrir ou garder une session.
 * Un compte en attente d'e-mail, en attente d'approbation ou refuse n'obtient aucune session.
 */
export function canHaveSession(user: { isActive: boolean; registrationStatus: string } | null | undefined): boolean {
  return Boolean(user?.isActive && user.registrationStatus === "ACTIVE");
}

/**
 * Un etudiant doit etre valide par le Super Admin avant d'obtenir son espace,
 * sauf si HEMIP l'avait deja prealablement inscrit comme etudiant.
 */
export function studentNeedsApproval(preEnrolled: { isActive: boolean; role: string } | null | undefined): boolean {
  return !(preEnrolled?.isActive && preEnrolled.role === "student");
}
