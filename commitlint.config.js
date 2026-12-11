// Regra determinística de Conventional Commits (feat, fix, docs, test, chore, ci, refactor...).
// O corpo e o rodapé podem ter linhas longas (trailers como Co-Authored-By).
module.exports = {
  extends: ["@commitlint/config-conventional"],
  rules: {
    "body-max-line-length": [0],
    "footer-max-line-length": [0],
    "header-max-length": [2, "always", 120],
    "subject-case": [0],
  },
};
