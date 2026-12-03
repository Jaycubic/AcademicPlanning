import { useEffect, useState } from 'react';
import { Button } from '@chakra-ui/react';

export const RESEND_SECONDS = 30;

const clock = (s) => (s < 100 ? `${s}s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);

// "Resend code" with a visible wait. The server enforces the same wait; this only shows it.
const ResendCodeButton = ({ onResend, initialSeconds = RESEND_SECONDS }) => {
  // A deadline rather than a decrementing number, so a background tab still shows the right time.
  const [deadline, setDeadline] = useState(() => Date.now() + initialSeconds * 1000);
  const [left, setLeft] = useState(initialSeconds);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setLeft(remaining);
      return remaining;
    };
    if (!tick()) return undefined;
    const timer = setInterval(() => {
      if (!tick()) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [deadline]);

  const wait = (seconds) => setDeadline(Date.now() + seconds * 1000);

  const resend = async () => {
    setSending(true);
    try {
      const result = await onResend();
      wait(result?.resendAfter || RESEND_SECONDS);
    } catch (error) {
      // The caller shows the message; here only the wait the server asked for matters.
      wait(error?.retryAfter || RESEND_SECONDS);
    } finally {
      setSending(false);
    }
  };

  return (
    <Button
      type="button"
      variant="link"
      colorScheme="vrv"
      fontSize="sm"
      onClick={resend}
      isDisabled={left > 0}
      isLoading={sending}
      loadingText="Sending"
    >
      {left > 0 ? `Resend code in ${clock(left)}` : 'Resend Verification Code'}
    </Button>
  );
};

export default ResendCodeButton;
