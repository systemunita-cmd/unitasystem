// Ícones de navegação do Grupo Unita — traço único, monocromáticos (herdam a cor do texto via currentColor).
// Usados nos menus laterais (CRM e Chatbot) no lugar dos emojis coloridos. Identidade azul — 16/12/2026.
// Para um item novo de menu: acrescente a forma aqui e use <IconeNav nome="..." />.
import type { ReactNode } from "react";

const FORMAS = {
  inicio: <><path d="M3 10.5 12 3l9 7.5" /><path d="M5 9.5V21h14V9.5" /><path d="M9.5 21v-6h5v6" /></>,
  visao: <><path d="M3 20.5h18" /><path d="M6 17v-6" /><path d="M11 17V5" /><path d="M16 17v-9" /></>,
  crm: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1" /></>,
  chat: <path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.6L3.5 20.5l1.4-4.6A8.5 8.5 0 1 1 21 11.5z" />,
  telefone: <path d="M21.5 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6 19.8 19.8 0 0 1-3.1-8.7A2 2 0 0 1 3.6 2h3a2 2 0 0 1 2 1.7c.1.96.33 1.9.7 2.8a2 2 0 0 1-.45 2.1L7.6 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.45c.9.37 1.84.6 2.8.7a2 2 0 0 1 1.7 2z" />,
  cobranca: <><rect x="3" y="6" width="18" height="14" rx="2" /><path d="M3 10.5h18" /><path d="M16 15h2" /><path d="M6 6V5a2 2 0 0 1 2-2h8" /></>,
  suporte: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="3.5" /><path d="m5.6 5.6 3.9 3.9" /><path d="m14.5 14.5 3.9 3.9" /><path d="m14.5 9.5 3.9-3.9" /><path d="m5.6 18.4 3.9-3.9" /></>,
  rh: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.7a3.5 3.5 0 0 1 0 6.6" /><path d="M18 14.3a6.5 6.5 0 0 1 3.5 5.7" /></>,
  ponto: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  financeiro: <><rect x="2.5" y="6" width="19" height="12" rx="2" /><circle cx="12" cy="12" r="2.5" /><path d="M6 12h.01" /><path d="M18 12h.01" /></>,
  configuracoes: <><path d="M4 6h9" /><path d="M17 6h3" /><circle cx="15" cy="6" r="2" /><path d="M4 12h3" /><path d="M11 12h9" /><circle cx="9" cy="12" r="2" /><path d="M4 18h11" /><path d="M19 18h1" /><circle cx="17" cy="18" r="2" /></>,
  funil: <path d="M3.5 4.5h17l-6.5 8V19l-4 2v-8.5z" />,
  vendas: <><path d="M6 7.5h12l1 13.5H5z" /><path d="M9 7.5V6a3 3 0 0 1 6 0v1.5" /></>,
  contatos: <><rect x="4" y="3" width="16" height="18" rx="2" /><circle cx="12" cy="10" r="3" /><path d="M8 17a4 4 0 0 1 8 0" /></>,
  dashboard: <><rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" /></>,
  negociacoes: <><path d="M4 7.5h14" /><path d="m15 4.5 3 3-3 3" /><path d="M20 16.5H6" /><path d="m9 13.5-3 3 3 3" /></>,
  conexoes: <><rect x="7" y="2.5" width="10" height="19" rx="2" /><path d="M11 18h2" /></>,
  automacao: <><rect x="4" y="8" width="16" height="12" rx="3" /><path d="M12 8V5" /><circle cx="12" cy="3.5" r="1.2" /><path d="M9 13v2" /><path d="M15 13v2" /></>,
  marketing: <><path d="M3.5 10.5v3a1 1 0 0 0 1 1H7l6 4.5v-14L7 9.5H4.5a1 1 0 0 0-1 1z" /><path d="M16.5 9a4 4 0 0 1 0 6" /><path d="M19 6.5a7.5 7.5 0 0 1 0 11" /></>,
  cadastro: <><path d="M3.5 12V4.5a1 1 0 0 1 1-1H12l8.5 8.5-8.5 8.5z" /><circle cx="8" cy="8" r="1.5" /></>,
  beneficios: <><rect x="3" y="8" width="18" height="4.5" rx="1" /><path d="M5 12.5V21h14v-8.5" /><path d="M12 8v13" /><path d="M12 8S10.5 4 8.5 4a2 2 0 0 0 0 4" /><path d="M12 8s1.5-4 3.5-4a2 2 0 0 1 0 4" /></>,
  recrutamento: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m20.5 20.5-5.4-5.4" /></>,
  desenvolvimento: <><path d="M2.5 9 12 4.5 21.5 9 12 13.5z" /><path d="M6.5 11.2v4.8c1.5 1.5 3.5 2.5 5.5 2.5s4-1 5.5-2.5v-4.8" /><path d="M21.5 9v5" /></>,
  documentos: <path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />,
  sair: <><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3" /><path d="m10 17 5-5-5-5" /><path d="M15 12H3.5" /></>,
  voltar: <><path d="M19 12H5" /><path d="m11 18-6-6 6-6" /></>,
  seta: <path d="m6 9 6 6 6-6" />,
} satisfies Record<string, ReactNode>;

export type NomeIcone = keyof typeof FORMAS;

export function IconeNav({ nome, tamanho = 18 }: { nome: NomeIcone; tamanho?: number }) {
  return (
    <svg width={tamanho} height={tamanho} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" style={{ flexShrink: 0 }}>
      {FORMAS[nome]}
    </svg>
  );
}
