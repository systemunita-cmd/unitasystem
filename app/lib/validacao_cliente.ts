// ═══════════════════════════════════════════════════════════════════════
// ✅ 14/11/2026 — Conferências dos dados do cliente (Nova Proposta e Editar venda)
//   • UF: lista fixa das 27 siglas ("GOIAS" / "goiás" → "GO")
//   • E-mail: formato e domínio digitado errado ("gmail.con" → "gmail.com")
//   • Data de nascimento: não pode ser futura nem de menor de 18 anos
//   • CEP: busca rua, bairro, cidade e UF no ViaCEP
// ═══════════════════════════════════════════════════════════════════════

export const UFS = [
  "AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG", "PA",
  "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO",
] as const;

export const NOME_UF: Record<string, string> = {
  AC: "Acre", AL: "Alagoas", AP: "Amapá", AM: "Amazonas", BA: "Bahia", CE: "Ceará", DF: "Distrito Federal",
  ES: "Espírito Santo", GO: "Goiás", MA: "Maranhão", MT: "Mato Grosso", MS: "Mato Grosso do Sul",
  MG: "Minas Gerais", PA: "Pará", PB: "Paraíba", PR: "Paraná", PE: "Pernambuco", PI: "Piauí",
  RJ: "Rio de Janeiro", RN: "Rio Grande do Norte", RS: "Rio Grande do Sul", RO: "Rondônia", RR: "Roraima",
  SC: "Santa Catarina", SP: "São Paulo", SE: "Sergipe", TO: "Tocantins",
};

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");

/** "GOIAS", "Goiás", " go " → "GO". Texto que não é UF volta como veio (sem espaços nas pontas). */
export function normalizarUF(v: any): string {
  const t = String(v ?? "").trim();
  if (!t) return "";
  const up = semAcento(t).toUpperCase();
  if ((UFS as readonly string[]).includes(up)) return up;
  for (const [sigla, nome] of Object.entries(NOME_UF)) if (semAcento(nome).toUpperCase() === up) return sigla;
  return t;
}

// ── E-mail ──────────────────────────────────────────────────────────────
// Domínios certos que aparecem nas vendas (não recebem sugestão).
const DOMINIOS_CERTOS = new Set([
  "gmail.com", "hotmail.com", "hotmail.com.br", "outlook.com", "outlook.com.br", "icloud.com", "me.com", "mac.com",
  "yahoo.com", "yahoo.com.br", "ymail.com", "live.com", "live.com.br", "msn.com", "aol.com", "mail.com",
  "bol.com.br", "uol.com.br", "terra.com.br", "ig.com.br", "globo.com", "r7.com", "protonmail.com", "proton.me",
]);
// Provedores grandes: o nome antes do ponto é comparado com estes (erro de 1–2 letras vira sugestão).
const PROVEDORES: { nome: string; com: string; br?: string }[] = [
  { nome: "gmail", com: "gmail.com" },
  { nome: "hotmail", com: "hotmail.com", br: "hotmail.com.br" },
  { nome: "outlook", com: "outlook.com", br: "outlook.com.br" },
  { nome: "icloud", com: "icloud.com" },
  { nome: "yahoo", com: "yahoo.com", br: "yahoo.com.br" },
];

function distancia(a: string, b: string): number {
  const m = a.length, n = b.length;
  const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1); // letras trocadas
  }
  return d[m][n];
}

export type AvisoEmail = { tipo: "erro"; texto: string } | { tipo: "sugestao"; texto: string; sugestao: string };

/** Domínio provável de um provedor grande ("gmial.con" → "gmail.com"); null se não parece com nenhum. */
function sugerirDominio(dominio: string): string | null {
  const d = dominio.replace(/,/g, ".").replace(/\.+$/, "");
  const nome = d.split(".")[0].replace(/^\d+/, "");
  const resto = d.slice(d.indexOf(".") + 1);
  const temBr = d.includes(".") && /\.br$|^br$|^com\.b$/.test(resto);
  let melhor: { p: (typeof PROVEDORES)[number]; dist: number } | null = null;
  for (const p of PROVEDORES) {
    const dist = nome.startsWith(p.nome) ? 0 : distancia(nome, p.nome); // "gmailcom", "gmailmcom" começam com gmail
    if (dist <= 2 && (!melhor || dist < melhor.dist)) melhor = { p, dist };
  }
  if (!melhor) return null;
  return temBr && melhor.p.br ? melhor.p.br : melhor.p.com;
}

/** null = e-mail vazio ou certo. "erro" = formato inválido. "sugestao" = domínio parecido com um provedor conhecido. */
export function conferirEmail(email: any): AvisoEmail | null {
  const t = String(email ?? "").trim();
  if (!t) return null;
  const m = /^([^@\s]+)@\s*(.+)$/.exec(t);
  if (!m) return { tipo: "erro", texto: /\s/.test(t) ? "O e-mail não pode ter espaço." : "E-mail inválido: precisa ter um @ (ex.: nome@gmail.com)." };
  const usuario = m[1];
  const dominioOrig = m[2].trim().toLowerCase();
  const digitosNoDominio = (/^(\d+)/.exec(dominioOrig) || [])[1] || ""; // "fulano@01gmail.com" → "fulano01@gmail.com"
  if (DOMINIOS_CERTOS.has(dominioOrig)) return null;
  const valido = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,}$/.test(dominioOrig) && !/\.\./.test(t) && !usuario.startsWith(".") && !usuario.endsWith(".");
  const sug = sugerirDominio(dominioOrig.replace(/\s+/g, ""));
  if (sug) {
    const sugestao = `${usuario}${digitosNoDominio}@${sug}`;
    if (sugestao.toLowerCase() !== t.toLowerCase()) return { tipo: "sugestao", texto: `Você quis dizer ${sugestao}?`, sugestao };
  }
  if (/\s/.test(t)) return { tipo: "erro", texto: "O e-mail não pode ter espaço." };
  if (!valido) return { tipo: "erro", texto: "E-mail inválido: confira o que vem depois do @ (ex.: gmail.com)." };
  // domínio de empresa terminando em ".con", ".cpm"… → ".com"
  const fim = dominioOrig.replace(/\.(con|cmo|cpm|ccom|comm|coom|vom|xom|cok)$/, ".com").replace(/\.com\.(b|bt|vr|brr)$/, ".com.br");
  if (fim !== dominioOrig) { const sugestao = `${usuario}@${fim}`; return { tipo: "sugestao", texto: `Você quis dizer ${sugestao}?`, sugestao }; }
  return null;
}

// ── Data de nascimento ──────────────────────────────────────────────────
export const IDADE_MINIMA = 18;

/** Idade completa em anos numa data (YYYY-MM-DD). null se a data não for válida. */
export function idadeEm(nascimentoISO: any, hoje = new Date()): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(nascimentoISO ?? ""));
  if (!m) return null;
  const [a, me, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (!a || me < 1 || me > 12 || d < 1 || d > 31) return null;
  let idade = hoje.getFullYear() - a;
  if (hoje.getMonth() + 1 < me || (hoje.getMonth() + 1 === me && hoje.getDate() < d)) idade--;
  return idade;
}

/** Mensagem de erro da data de nascimento (null = vazia ou certa). */
export function conferirNascimento(nascimentoISO: any, hoje = new Date()): string | null {
  const t = String(nascimentoISO ?? "").trim();
  if (!t) return null;
  const idade = idadeEm(t, hoje);
  if (idade === null) return "Data de nascimento inválida.";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t)!;
  const nasc = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (nasc.getTime() > hoje.getTime()) return "A data de nascimento está no futuro — confira o ano.";
  if (idade < IDADE_MINIMA) return `Tem ${idade} ${idade === 1 ? "ano" : "anos"}: precisa ter pelo menos ${IDADE_MINIMA}. Confira o ano.`;
  if (idade > 110) return `${idade} anos? Confira o ano.`;
  return null;
}

// ── CEP (ViaCEP) ────────────────────────────────────────────────────────
export type EnderecoCep = { logradouro: string; bairro: string; cidade: string; uf: string };

/** Busca o endereço do CEP. null = CEP não existe; lança erro se não deu para consultar. */
export async function buscarEnderecoPorCep(cep: any): Promise<EnderecoCep | null> {
  const limpo = String(cep ?? "").replace(/\D/g, "");
  if (limpo.length !== 8) return null;
  const r = await fetch(`https://viacep.com.br/ws/${limpo}/json/`);
  if (!r.ok) throw new Error(`ViaCEP ${r.status}`);
  const d = await r.json();
  if (!d || d.erro) return null;
  return { logradouro: d.logradouro || "", bairro: d.bairro || "", cidade: d.localidade || "", uf: d.uf || "" };
}

export const mascaraCEP = (v: any) => String(v ?? "").replace(/\D/g, "").slice(0, 8).replace(/^(\d{5})(\d)/, "$1-$2");
