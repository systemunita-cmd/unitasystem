// 📱 20/11/2026: dados da linha móvel em venda COMBO (fibra + pós).
// Fica em dados_customizados (sem coluna nova no banco):
//   movel_status    → Aguardando ativação / Ativado / Não ativado
//   movel_iccid     → só quando Ativado (opcional)
//   movel_tipo      → Ativação / Migração / Portabilidade
//   movel_numero_portabilidade → só na Portabilidade
//   movel_chip      → na Ativação e na Portabilidade: Físico / E-SIM Digital
//   movel_aparelho  → só no E-SIM: aparelho compatível ("OUTRO" → movel_aparelho_outro)
//   movel_enviado   → só no chip Físico: Sim / Não
//   movel_rastreio  → só se Enviado = Sim (opcional)

export const MOVEL_STATUS = ["AGUARDANDO ATIVAÇÃO", "ATIVADO", "NÃO ATIVADO"];
export const MOVEL_TIPO = ["ATIVAÇÃO", "MIGRAÇÃO", "PORTABILIDADE"];
export const MOVEL_CHIP = ["FÍSICO", "E-SIM DIGITAL"];
export const MOVEL_ENVIADO = ["SIM", "NÃO"];

// Aparelhos que aceitam E-SIM (lista passada pela operação em 20/11/2026) — um modelo por linha
const pre = (p: string, l: string[]) => l.map(x => `${p} ${x}`);
export const APARELHOS_ESIM: [string, string[]][] = [
  ["Apple", [
    ...pre("iPhone", ["11", "11 Pro", "11 Pro Max"]),
    ...pre("iPhone", ["12", "12 Mini", "12 Pro", "12 Pro Max"]),
    ...pre("iPhone", ["13", "13 Mini", "13 Pro", "13 Pro Max"]),
    ...pre("iPhone", ["14", "14 Plus", "14 Pro", "14 Pro Max"]),
    ...pre("iPhone", ["15", "15 Plus", "15 Pro", "15 Pro Max"]),
    ...pre("iPhone", ["16", "16 Plus", "16 Pro", "16 Pro Max", "16e"]),
    ...pre("iPhone", ["17", "17 Pro", "17 Pro Max", "17e"]),
    ...pre("iPhone", ["18 Pro", "18 Pro Max"]),
    ...pre("iPhone", ["Duo", "Air"]),
    ...pre("iPhone", ["SE 2ª Geração", "SE 3ª Geração"]),
    ...pre("iPhone", ["XR", "XS", "XS Max"]),
    ...pre("Apple Watch", ["Series 3", "Series 4", "Series 5", "Series 6", "Series 7", "Series 8", "Series 9", "Series 10", "Ultra", "Ultra 2", "SE", "SE 2"]),
  ]],
  ["Motorola", [
    ...pre("Edge", ["40", "40 Neo", "50", "50 Fusion", "60", "60 Fusion", "60 Neo", "70"]),
    ...pre("Moto", ["G34 5G", "G35 5G", "G37 5G", "G47 5G", "G53 5G", "G54 5G", "G56 5G", "G75 5G", "G84 5G", "G86 5G"]),
    "Razr", ...pre("Razr", ["40", "40 Ultra", "50 Ultra", "60 Ultra", "70 Ultra", "Fold"]),
    "Signature",
  ]],
  ["Samsung", [
    ...pre("Galaxy", ["A37 5G", "A55 5G", "A56 5G", "A57 5G"]),
    ...pre("Galaxy", ["S20", "S20 Plus", "S20 Ultra"]),
    ...pre("Galaxy", ["S21", "S21 Plus", "S21 Ultra", "S21 FE 5G EE"]),
    ...pre("Galaxy", ["S22", "S22 Plus", "S22 Ultra", "S22 FE"]),
    ...pre("Galaxy", ["S23", "S23+"]),
    ...pre("Galaxy", ["S24", "S24 Plus", "S24 Ultra", "S24 FE"]),
    ...pre("Galaxy", ["S25", "S25 Plus", "S25 Ultra", "S25 Edge", "S25 FE"]),
    ...pre("Galaxy", ["S26", "S26 Plus", "S26 Ultra"]),
    ...pre("Galaxy", ["Z Flip", "Z Flip 3", "Z Flip 4", "Z Flip 5", "Z Flip 6", "Z Flip 7", "Z Flip 7 FE", "Z Flip 8"]),
    ...pre("Galaxy", ["Z Fold 3", "Z Fold 4", "Z Fold 5", "Z Fold 6", "Z Fold 7", "Z Fold 8", "Z Fold 8 Ultra"]),
    ...pre("Galaxy", ["Note 20", "Note 20 Ultra"]),
    ...pre("Watch", ["3 LTE", "4 LTE", "4 Classic LTE", "5 LTE", "5 Pro LTE", "6 LTE", "6 Classic LTE", "7 LTE", "Ultra LTE"]),
  ]],
  ["Jovi", [
    "V70", "Y21 5G", "X300 FE", "X300 Ultra",
  ]],
];

export const CAMPOS_MOVEL = ["movel_status", "movel_iccid", "movel_tipo", "movel_numero_portabilidade", "movel_chip", "movel_aparelho", "movel_aparelho_outro", "movel_enviado", "movel_rastreio"];

// opção "Outro" no aparelho do E-SIM → campo para digitar o modelo
export const APARELHO_OUTRO = "OUTRO";

// (62) 99999-9999 enquanto digita
export function mascaraTelefoneMovel(v: string): string {
  const d = String(v || "").replace(/\D/g, "").slice(0, 11);
  if (d.length <= 2) return d ? `(${d}` : "";
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

// Quais campos do móvel valem com as escolhas atuais (o resto fica escondido e é apagado ao salvar)
export function camposMovelVisiveis(d: Record<string, any>): string[] {
  const v = ["movel_status"];
  if (d.movel_status === "ATIVADO") v.push("movel_iccid");
  v.push("movel_tipo");
  if (d.movel_tipo === "PORTABILIDADE") v.push("movel_numero_portabilidade");
  // 20/11/2026: chip (Físico / E-SIM) na Ativação e também na Portabilidade
  if (d.movel_tipo === "ATIVAÇÃO" || d.movel_tipo === "PORTABILIDADE") {
    v.push("movel_chip");
    if (d.movel_chip === "E-SIM DIGITAL") {
      v.push("movel_aparelho");
      if (d.movel_aparelho === APARELHO_OUTRO) v.push("movel_aparelho_outro");
    }
    if (d.movel_chip === "FÍSICO") {
      v.push("movel_enviado");
      if (d.movel_enviado === "SIM") v.push("movel_rastreio");
    }
  }
  return v;
}

export const ROTULO_MOVEL: Record<string, string> = {
  movel_status: "Status do móvel",
  movel_iccid: "ICCID",
  movel_tipo: "Tipo da linha",
  movel_numero_portabilidade: "Número da portabilidade",
  movel_chip: "Chip",
  movel_aparelho: "Aparelho (E-SIM)",
  movel_aparelho_outro: "Qual aparelho?",
  movel_enviado: "Chip enviado",
  movel_rastreio: "Código de rastreio",
};

// Linhas para mostrar nos detalhes (só as que valem e têm valor)
export function linhasMovel(d: Record<string, any>): { label: string; valor: string }[] {
  return camposMovelVisiveis(d)
    .filter(s => s !== "movel_aparelho_outro" && d[s] != null && String(d[s]).trim() !== "")
    .map(s => {
      // "Outro" → mostra o que foi digitado no lugar
      if (s === "movel_aparelho" && d[s] === APARELHO_OUTRO) {
        const t = String(d.movel_aparelho_outro || "").trim();
        return { label: ROTULO_MOVEL[s], valor: t ? `Outro: ${t}` : "Outro" };
      }
      return { label: ROTULO_MOVEL[s], valor: String(d[s]) };
    });
}

// Falta digitar o aparelho quando escolheu "Outro"?
export function faltaAparelhoOutro(d: Record<string, any>): boolean {
  return camposMovelVisiveis(d).includes("movel_aparelho_outro") && String(d.movel_aparelho_outro || "").trim() === "";
}

// Limpa o que não vale mais (ex.: trocou E-SIM para Físico → some o aparelho)
export function limparMovel(d: Record<string, any>, ehCombo: boolean | null): void {
  if (ehCombo === false) { for (const s of CAMPOS_MOVEL) delete d[s]; return; }
  const vale = new Set(camposMovelVisiveis(d));
  for (const s of CAMPOS_MOVEL) if (!vale.has(s)) delete d[s];
}
