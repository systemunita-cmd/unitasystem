# Design System — Grupo Unita

**Padrão institucional definitivo.** Desde dezembro de 2026, a identidade visual do CRM Grupo Unita é **azul-escuro**, com tema exclusivamente claro. Toda tela nova ou alterada segue este documento. O verde **não** é mais cor institucional.

## Onde ficam as cores

| Onde | Uso |
|---|---|
| `app/globals.css` (variáveis `--u-*`) | Fonte central: CSS, `<style>`, Tailwind e `style={{}}` com `var(--u-…)` |
| `app/lib/tema.ts` (`MARCA`, `SUPERFICIE`, `SEMANTICA`, `SERIES_GRAFICO`, `FOCO_ANEL`) | Espelho em TypeScript, para quando a cor precisa ser concatenada ou passada a bibliotecas como o Recharts |
| `testes/tema_tokens.test.mjs` | Garante que os dois lados são iguais, que o contraste passa no WCAG AA e que os padrões abaixo continuam valendo |

Não espalhe hexadecimais novos: use o token. Se faltar um token, crie-o nos dois arquivos e no teste.

## Paleta

**Institucional**

| Token | Hex | Uso |
|---|---|---|
| `--u-marca` | `#003366` | Identidade principal, texto do item ativo, texto de botão secundário |
| `--u-marca-profunda` | `#00254D` | Cabeçalhos e faixas institucionais |
| `--u-acao` | `#005CA9` | Botão primário, links, foco, interruptor ligado |
| `--u-acao-hover` | `#004A8C` | Hover e active do primário |
| `--u-marca-suave` | `#EAF2FA` | Item selecionado e destaques informativos |
| `--u-marca-borda` | `#C5D8EC` | Borda de elementos em azul suave |

**Superfícies e texto**

| Token | Hex | Uso |
|---|---|---|
| `--u-fundo` | `#F6F8FB` | Fundo geral |
| `--u-card` | `#FFFFFF` | Cartões, tabelas e modais |
| `--u-texto` | `#0F172A` | Texto principal |
| `--u-texto2` | `#5B6B80` | Texto secundário (passa no AA também sobre o fundo geral) |
| `--u-borda-padrao` | `#E2E8F0` | Bordas e divisórias |

**Semânticas**

As cores semânticas não podem ser trocadas por azul. A coluna "Cor" vale para ícones, barras e preenchimentos; a coluna "Texto" vale para texto pequeno.

| Significado | Cor | Texto |
|---|---|---|
| Sucesso, positivo, pago, instalado, meta atingida | `#15803D` | `#15803D` |
| Informação, em andamento | `#0284C7` | `#0369A1` |
| Atenção, pendência | `#D97706` | `#B45309` |
| Erro, cancelamento, risco | `#DC2626` | `#B91C1C` |
| Neutro | `#64748B` | `#5B6B80` |

## Regras

1. O azul conduz a identidade, mas branco e neutros continuam predominantes. Não pinte todos os cartões e títulos de azul.
2. Verde só com significado operacional de sucesso. Os canais externos mantêm a cor própria, como o WhatsApp.
3. Nada de gradiente em botões. Gradiente só em faixas e cabeçalhos institucionais, com moderação.
4. Não usar regra global `::selection` colorida: ela já causou fundos azuis atrás dos textos do menu. Botões, abas e menus usam `user-select: none`.
5. O texto nunca pode ter a mesma cor do fundo. Há teste para isso.
6. Tema claro apenas.
7. Contraste mínimo WCAG AA: 4,5:1 para texto pequeno.

## Botões (`.u-btn--*`)

| Padrão | Aparência |
|---|---|
| Primário (`--primario`) | Fundo `--u-acao`, texto branco, hover `--u-acao-hover` |
| Secundário (`--secundario`) | Fundo branco, borda neutra `#CBD5E1`, texto `--u-marca` |
| Terciário (`--terciario`) | Texto azul, sem preenchimento |
| Destrutivo (`--perigo`, `--perigo-suave`) | Vermelho, só para ações destrutivas |
| Desabilitado | Tons neutros (cinza), sem azul |

O foco usa anel azul (`FOCO_ANEL` ou `--u-foco-anel-padrao`).

## Navegação lateral (`.u-nav`, `.u-nav-item`)

- Toda barra lateral usa `<nav aria-label="…" className="u-nav">`.
- Cada item usa `className="u-nav-item"`.
- O item ativo recebe `ativo` ou `aria-current="page"`.
- Para o grupo aberto, use `grupo-ativo`.

| Estado | Aparência |
|---|---|
| Inativo | Transparente, sem borda, texto neutro |
| Hover | `#F1F5F9` |
| Ativo | Preenchimento integral `--u-marca-suave`, texto `--u-marca` e ícone `--u-acao` |

Classes auxiliares:
- `u-nav-item--sub` para subitens;
- `u-nav-item--sair` para o "Sair";
- `u-nav-seta` para a seta de grupo;
- `u-nav-icone` para o ícone.

Os ícones vêm de `app/components/IconeNav.tsx`: são ícones de linha monocromáticos que usam `currentColor`. Não use emojis como ícones de navegação. Para um ícone novo, acrescente-o ao `IconeNav`.

## Gráficos

- Séries sem significado semântico usam `SERIES_GRAFICO`, que começa pelo azul institucional.
- Séries de sucesso, risco ou atenção usam as cores de `SEMANTICA`.

## Histórico

A documentação completa (auditoria, decisões, capturas de antes e depois, testes) está fora do repositório, em `documentacao/design-review/identidade-azul/`. As etapas foram:

- **Etapa 01:** identidade azul.
- **Etapa 02:** refinamento de contraste, botões sólidos e Chat.
- **Homologação H1:** correção do menu lateral.
