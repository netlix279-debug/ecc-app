/**
 * Adapter pengiriman pesan. Belum ada provider WA/email sungguhan, jadi bawaannya `console`:
 * pengiriman dianggap berhasil dan hanya dicatat jumlahnya di log (isi pesan tidak dicetak).
 * Provider sungguhan cukup mengimplementasikan `MessageProvider` lalu dipilih lewat env MESSAGE_PROVIDER.
 */
export type Kanal = 'wa' | 'email';
export interface MessageProvider {
  name: string;
  send(m: { kanal: Kanal; to: string; subject: string; text: string }): Promise<{ ok: true } | { ok: false; error: string }>;
}

export const consoleProvider: MessageProvider = {
  name: 'console',
  async send(m) {
    if (process.env.NODE_ENV !== 'test') console.log(`[pesan:console] ${m.kanal} -> ${m.to.slice(0, 3)}*** (simulasi)`);
    return { ok: true };
  },
};

export function providerFromEnv(): MessageProvider {
  const name = process.env.MESSAGE_PROVIDER ?? 'console';
  if (name === 'console') return consoleProvider;
  throw new Error(`MESSAGE_PROVIDER "${name}" belum diimplementasikan. Gunakan "console" atau tambahkan adapter di src/core/provider.ts.`);
}
