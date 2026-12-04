/** Header title. An explicit job title (profiles.job_title) wins; otherwise one name per role. */

export const ROLE_TITLES = {
  promoter: { pt: "Promotor de vendas", en: "Sales promoter" },
  manager: { pt: "Gestor de rotas", en: "Route manager" },
  seller: { pt: "Vendedor", en: "Seller" },
};

/** @param {string} role  @param {string|null|undefined} jobTitle  @param {"pt"|"en"} lang */
export function roleTitle(role, jobTitle, lang = "en") {
  const own = typeof jobTitle === "string" ? jobTitle.replace(/\s+/g, " ").trim() : "";
  if (own) return own;
  const key = String(role || "").trim().toLowerCase();
  if (ROLE_TITLES[key]) return ROLE_TITLES[key][lang] ?? ROLE_TITLES[key].en;
  return key ? key[0].toUpperCase() + key.slice(1) : lang === "pt" ? "Colaborador" : "Team member";
}

/** Access never depends on the title: only on the role. */
export const isManagement = (role) => role === "manager";
