import { useEffect, useState } from 'react';
import { requireOptionalNativeModule } from 'expo';
import { codeFromSms } from './phone-input';

// The sign-in code fills itself in on Android (AUTH-15), through the app's own
// module (modules/sms-code), which needs no permission to read messages. On
// iPhone the keyboard offers the code instead: Apple gives apps no other way.
// Versions of the app installed before the module simply do not have it.
interface SmsCodeModule {
  appHash(): string | null;
  /** `ask`: any SMS with a code, after Android asks the person. */
  listen(ask: boolean): boolean;
  stop(): void;
  addListener(name: 'onMessage', fn: (e: { message: string }) => void): { remove(): void };
}
const native = requireOptionalNativeModule<SmsCodeModule>('NhongaSmsCode');

export interface SmsCode {
  /** The code that arrived, or ''. */
  code: string;
  /** Waiting for the message right now. */
  waiting: boolean;
  /** Call before asking the server for a code; returns what to send with it. */
  start: () => { appHash?: string };
  /** Call with the server's answer. */
  sent: (answer: { channel?: string; autoRead?: boolean }) => void;
}

export function useSmsCode(): SmsCode {
  const [code, setCode] = useState('');
  const [waiting, setWaiting] = useState(false);

  useEffect(() => {
    if (!native) return;
    const sub = native.addListener('onMessage', ({ message }) => {
      setCode(codeFromSms(message));
      setWaiting(false);
    });
    return () => {
      sub.remove();
      native.stop();
    };
  }, []);

  return {
    code,
    waiting,
    start: () => {
      setCode('');
      const appHash = native?.appHash();
      // Already listening when the message arrives, however fast that is.
      native?.listen(false);
      return appHash ? { appHash } : {};
    },
    sent: ({ channel, autoRead }) => {
      if (!native || channel !== 'sms') {
        native?.stop();
        setWaiting(false);
        return;
      }
      // The server does not know this copy of the app: Android asks first.
      setWaiting(autoRead ? true : native.listen(true));
    },
  };
}
