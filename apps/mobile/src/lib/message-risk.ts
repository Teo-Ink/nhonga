// Scam warnings in messages (GROW-03).
//
// The usual classifieds scams in Mozambique ask the buyer to pay before
// seeing the item, ask for an M-Pesa/e-Mola code or PIN, claim a payment
// was sent "by mistake" so the money must be returned, or move the talk to
// a link outside Nhonga. A message from the other person that looks like one
// of these gets a warning beside it. The message is still shown: this warns,
// it does not censor.
//
// KEEP IN STEP: apps/mobile/src/lib/message-risk.ts is a copy of this file
// (the app does not use this package); a test checks they are the same.

export type MessageRisk = 'advance' | 'code' | 'reversal' | 'link';

const RULES: ReadonlyArray<[MessageRisk, RegExp]> = [
  [
    'code',
    /\b(pin|otp|senha|palavra[- ]passe|c[oó]digo (de )?(confirma[cç][aã]o|verifica[cç][aã]o|m-?pesa|e-?mola|secreto)|me (manda|envia|passa) o c[oó]digo)\b/i,
  ],
  [
    'reversal',
    /\b(enviei|mandei|transferi|depositei)\b.{0,40}\b(engano|errado)\b|\b(revert(er|a)|devolv(er|a)|reembols(ar|e))\b.{0,40}\b(dinheiro|valor|saldo|m-?pesa|e-?mola)\b/i,
  ],
  [
    'advance',
    /\b(pag(ar|ue|a)|envi(ar|e|a)|transfer(ir|e|a)|deposit(ar|e|a)|mand(ar|e|a))\b.{0,40}\b(adiantad[oa]|antes|primeiro|sinal|reserva|taxa de entrega|transporte)\b|\b(sinal|adiantamento|pagamento antecipado)\b/i,
  ],
  ['link', /\bhttps?:\/\/(?!([a-z0-9-]+\.)*nhonga\.co\.mz)[^\s]+|\bbit\.ly\/|\bwa\.me\//i],
];

export const MESSAGE_RISK_TEXT: Record<MessageRisk, string> = {
  advance:
    'Cuidado: pedem pagamento antes de ver o produto. Pague só depois de ver e testar, num lugar público.',
  code: 'Nunca partilhe códigos, PIN ou senhas, nem que digam ser do Nhonga ou da M-Pesa.',
  reversal:
    'Cuidado: "enviei por engano" é uma burla comum. Confirme o seu saldo na M-Pesa ou e-Mola antes de devolver qualquer valor.',
  link: 'Cuidado com links para fora do Nhonga: podem pedir os seus dados ou o seu dinheiro.',
};

/** The first warning a message deserves, or null. */
export function messageRisk(text: string): MessageRisk | null {
  for (const [risk, re] of RULES) if (re.test(text)) return risk;
  return null;
}
