// 🔓 16/11/2026: aviso de janela entre a tela de bater ponto (crm/ponto/page.tsx) e a trava do CRM (crm/layout.tsx).
//    Quando a ENTRADA é registrada, a trava confere de novo e libera o sistema sozinho
//    (antes o vendedor tinha que tocar em "Já bati — atualizar e liberar").
//    Fica fora do page.tsx porque arquivo de página do Next.js só pode exportar a página.
export const EVENTO_ENTRADA_REGISTRADA = "unita:ponto-entrada-registrada";

/** Chamar depois de gravar uma batida. Só avisa quando é a Entrada; espera um pouco para a pessoa ver a confirmação. */
export function avisarEntradaRegistrada(tipo: string) {
  if (tipo !== "Entrada" || typeof window === "undefined") return;
  window.setTimeout(() => window.dispatchEvent(new Event(EVENTO_ENTRADA_REGISTRADA)), 1200);
}
