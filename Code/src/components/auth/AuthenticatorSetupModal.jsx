import { useEffect, useState } from 'react';
import {
  Alert, AlertIcon, Button, Code, FormControl, FormLabel, Image, Input,
  Modal, ModalBody, ModalCloseButton, ModalContent, ModalHeader, ModalOverlay, Stack, Text,
} from '@chakra-ui/react';
import QRCode from 'qrcode';
import { authService } from '../../services/authService';

// Administrators only (the server enforces it): a second way to sign in when the emailed code does not arrive.
const AuthenticatorSetupModal = ({ isOpen, onClose }) => {
  const [configured, setConfigured] = useState(null);
  const [password, setPassword] = useState('');
  const [enrolment, setEnrolment] = useState(null); // { secret, qr }
  const [code, setCode] = useState('');
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setPassword('');
    setEnrolment(null);
    setCode('');
    setDone(false);
    setError('');
    setConfigured(null);
    authService.authenticatorStatus()
      .then((data) => setConfigured(Boolean(data.configured)))
      .catch((err) => setError(err.message));
  }, [isOpen]);

  const run = async (event, work) => {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      await work();
    } catch (err) {
      setError(err.message || 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const start = (event) => run(event, async () => {
    const { secret, otpauthUrl } = await authService.authenticatorSetup(password);
    const qr = await QRCode.toDataURL(otpauthUrl, { width: 200, margin: 1 });
    setPassword('');
    setEnrolment({ secret, qr });
  });

  const confirm = (event) => run(event, async () => {
    await authService.authenticatorConfirm(code);
    setDone(true);
    setConfigured(true);
  });

  return (
    <Modal isOpen={isOpen} onClose={onClose} isCentered size="md">
      <ModalOverlay />
      <ModalContent mx={4}>
        <ModalHeader>Authenticator App</ModalHeader>
        <ModalCloseButton />
        <ModalBody pb={6}>
          <Stack spacing={4}>
            {error && (
              <Alert status="error" borderRadius="md">
                <AlertIcon />
                {error}
              </Alert>
            )}
            {done ? (
              <>
                <Alert status="success" borderRadius="md">
                  <AlertIcon />
                  Your authenticator app is ready. At sign-in, choose &quot;Use your authenticator app instead&quot;.
                </Alert>
                <Button onClick={onClose}>Close</Button>
              </>
            ) : enrolment ? (
              <Stack as="form" onSubmit={confirm} spacing={4}>
                <Text>Scan this with your authenticator app, or type the key in by hand.</Text>
                <Image src={enrolment.qr} alt="Authenticator QR code" boxSize="200px" alignSelf="center" />
                <Code alignSelf="center" wordBreak="break-all">{enrolment.secret}</Code>
                <FormControl isRequired>
                  <FormLabel>Code from the app</FormLabel>
                  <Input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" maxLength={6} />
                </FormControl>
                <Button type="submit" colorScheme="vrv" isLoading={busy} isDisabled={code.length !== 6}>Confirm</Button>
              </Stack>
            ) : (
              <Stack as="form" onSubmit={start} spacing={4}>
                <Text>
                  {configured === null && 'Checking your account...'}
                  {configured === true && 'An authenticator app is already set up. Continue only if you want to replace it.'}
                  {configured === false && 'Not set up yet. It lets you sign in when the emailed code does not arrive.'}
                </Text>
                <FormControl isRequired>
                  <FormLabel>Current password</FormLabel>
                  <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
                </FormControl>
                <Button type="submit" colorScheme="vrv" isLoading={busy} isDisabled={!password}>Continue</Button>
              </Stack>
            )}
          </Stack>
        </ModalBody>
      </ModalContent>
    </Modal>
  );
};

export default AuthenticatorSetupModal;
