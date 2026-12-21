# Leaf

Active app in `web/`. Run npm there. Root `src/`, `public/` and `tests/` describe the prior Rust application. Use them only for parity or migration work.

Start with `npm run --silent context -- <symbol-or-file>`. Use editor definitions and references, then read the enclosing declaration. The focused guide in `.github/skills/leaf-navigation/SKILL.md` maps feature paths and checks.

Keep the Access identity, database and bucket server-only. Browser payloads must never include environment bindings, API tokens, provider subjects or credentials. Prefer local binding tests and synthetic fixtures. A remote deployment or migration is a separate action.
