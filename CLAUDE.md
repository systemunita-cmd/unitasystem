# CRM Grupo Unita — instruções do projeto

## Identidade visual (padrão definitivo)

A identidade institucional é **azul-escuro**, com tema exclusivamente claro. Antes de criar ou alterar qualquer tela, leia [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md).

- Use os tokens `--u-*` de `app/globals.css` ou as constantes de `app/lib/tema.ts`. Não espalhe hexadecimais novos.
- Verde só significa sucesso. Vermelho, âmbar e info continuam semânticos.
- Siga os padrões de botões (`.u-btn--*`) e a navegação lateral (`.u-nav`, `.u-nav-item`, `IconeNav`).
- Branco e neutros predominam; azul conduz.
- Rode `node --test testes/*.test.mjs` antes de publicar. `testes/tema_tokens.test.mjs` verifica tokens e contraste.

## Publicação

Um push na branch `main` publica em produção automaticamente pela Vercel. Commit, push e deploy só acontecem com autorização explícita do responsável.
