// Login.jsx
import React, { useState, useEffect, useRef } from 'react';
import {
  Box,
  Button,
  FormControl,
  FormLabel,
  Input,
  Stack,
  Alert,
  AlertIcon,
  useColorModeValue,
  Card,
  CardBody,
  Heading,
  Text,
  useToast,
  InputGroup,
  InputRightElement,
  IconButton,
  Image,
  Skeleton,
} from '@chakra-ui/react';
import { useNavigate, useLocation } from 'react-router-dom';
import { authService } from '../services/authService';
import { takeSessionNotice } from '../utils/sessionGuard';
import { EyeIcon, EyeSlashIcon } from '@heroicons/react/24/outline';
import QRCode from 'qrcode';
import ResendCodeButton, { RESEND_SECONDS } from '../components/auth/ResendCodeButton';

function Login() {
  const cmv1 = useColorModeValue('gray.200', 'gray.600'); // hoisted: Rules of Hooks
  const cmv2 = useColorModeValue('vrv.400', 'vrv.300'); // hoisted: Rules of Hooks
  const cmv3 = useColorModeValue('vrv.500', 'vrv.400'); // hoisted: Rules of Hooks
  const cmv4 = useColorModeValue('0 0 0 1px var(--chakra-colors-vrv-500)', '0 0 0 1px var(--chakra-colors-vrv-400)'); // hoisted: Rules of Hooks
  const cmv5 = useColorModeValue('gray.400', 'gray.500'); // hoisted: Rules of Hooks
  const cmv6 = useColorModeValue('gray.600', 'gray.400'); // hoisted: Rules of Hooks
  const bgColor = useColorModeValue('white', 'gray.800');
  const borderColor = useColorModeValue('#293836', '#293836');
  const textColor = useColorModeValue('gray.600', 'gray.400');
  const alertBg = useColorModeValue('vrv.50', 'rgba(48, 73, 69, 0.2)');
  const alertColor = useColorModeValue('vrv.700', 'vrv.200');
  const alertIconColor = useColorModeValue('vrv.500', 'vrv.200');
  const bgGradient = useColorModeValue(
    'linear-gradient(to bottom, #2563EB, #1f6fa0, #103d65)', // Light mode: darker teal → ocean blue → navy
    'linear-gradient(to bottom, #3b4654, #2c3440, #1e252e)'  // Dark mode: more muted, subtle grays
  );


  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [twoFACode, setTwoFACode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [isVerificationStep, setIsVerificationStep] = useState(false);
  const [twoFAStep, setTwoFAStep] = useState(null);
  const [secret, setSecret] = useState('');
  const [userId, setUserId] = useState(null);
  const [resendAt, setResendAt] = useState(0); // kept here so switching screens does not restart the wait
  const [codeSent, setCodeSent] = useState(true);
  const [fallbackTicket, setFallbackTicket] = useState(null); // only ever issued to admins
  const [useAuthenticator, setUseAuthenticator] = useState(false);
  const [authenticatorCode, setAuthenticatorCode] = useState('');
  const [isProcessing, setIsProcessing] = useState(true);
  const [forgotPasswordStep, setForgotPasswordStep] = useState(null);
  const [resetUserId, setResetUserId] = useState(null);
  const [resetToken, setResetToken] = useState(null);
  const [isNavigating, setIsNavigating] = useState(false);

  const navigate = useNavigate();
  const toast = useToast();
  const location = useLocation();
  const qrCanvasRef = useRef(null);

  useEffect(() => {
    authService.init();
    const sessionNotice = takeSessionNotice(); // e.g. "signed in on another device"
    if (sessionNotice) setError(sessionNotice);
    const query = new URLSearchParams(location.search);
    const user = query.get('user');
    const expiresAt = query.get('expiresAt');
    const token = query.get('token');
    const errorMsg = query.get('error');
    if (user && expiresAt) {
      localStorage.setItem('user', user);
      localStorage.setItem('expiresAt', expiresAt);
      if (token) {
        localStorage.setItem('token', token);
      }
      toast({ title: 'Login Successful', status: 'success', duration: 3000 });
      setIsNavigating(true);

      let targetPath = '/';
      try {
        const parsed = typeof user === 'string' ? JSON.parse(user) : user;
        if (parsed?.role === 'SportsSecretary') {
          targetPath = '/sports-masterclass-dashboard';
        }
      } catch (e) {
        // fallback to '/'
      }
      setTimeout(() => navigate(targetPath), 1500);
    } else if (errorMsg) {
      setError(decodeURIComponent(errorMsg));
      // Clear the error from URL so it doesn't persist on reload
      window.history.replaceState({}, document.title, window.location.pathname);
      setIsProcessing(false);
    } else {
      setIsProcessing(false);
    }
  }, [location, navigate, toast]);

  useEffect(() => {
    if (twoFAStep === 'setup' && secret && qrCanvasRef.current) {
      const otpauthUrl = `otpauth://totp/FLAME%20STS:${email}?secret=${secret}&issuer=FLAME%20STS`;
      QRCode.toCanvas(qrCanvasRef.current, otpauthUrl, { width: 200 }, (error) => {
        if (error) console.error('QR Code generation error:', error);
      });
    }
  }, [twoFAStep, secret, email]);

  if (isProcessing) {
    return <Box textAlign="center">Processing login...</Box>;
  }

  if (isNavigating) {
    return (
      <Box
        h="100vh"
        w="100vw"
        display="flex"
        alignItems="center"
        justifyContent="center"
        bg={bgGradient}
        p={4}
      >
        <Card
          bg={bgColor}
          w={{ base: 'full', md: 'md' }}
          maxW="400px"
          boxShadow="xl"
          borderRadius="xl"
          border="1px solid"
          borderColor={borderColor}
          p={6}
        >
          <CardBody>
            <Stack spacing={6}>
              <Box textAlign="center">
                <Skeleton height="100px" width="100px" mb={4} borderRadius="full" />
                <Skeleton height="32px" width="200px" mb={2} />
                <Skeleton height="20px" width="150px" />
              </Box>
              <Stack spacing={4}>
                <Skeleton height="50px" />
                <Skeleton height="50px" />
                <Skeleton height="50px" />
                <Skeleton height="50px" />
              </Stack>
            </Stack>
          </CardBody>
        </Card>
      </Box>
    );
  }

  const holdResend = (seconds) => setResendAt(Date.now() + seconds * 1000);
  const resendSecondsLeft = () => Math.max(0, Math.ceil((resendAt - Date.now()) / 1000));

  const openVerification = (data, { sent, wait }) => {
    setUserId(data.userId);
    setCodeSent(sent);
    holdResend(wait);
    setFallbackTicket(data.fallbackTicket || null);
    setUseAuthenticator(false);
    setAuthenticatorCode('');
    setCode('');
    setIsVerificationStep(true);
  };

  const leaveVerification = () => {
    setIsVerificationStep(false);
    setFallbackTicket(null);
    setUseAuthenticator(false);
    setError('');
  };

  const handleVerifyAuthenticator = async (e) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);
    try {
      await authService.verifyAuthenticator(fallbackTicket, authenticatorCode);
      toast({ title: 'Login Successful', status: 'success', duration: 3000 });
      setIsNavigating(true);
      setTimeout(() => navigate('/'), 1500);
    } catch (err) {
      setError(err.message || 'Authenticator sign-in failed');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);
    try {
      const response = await authService.login(email, password);
      if (response.message === 'verify') {
        openVerification(response, { sent: true, wait: response.resendAfter ?? RESEND_SECONDS });
      } else if (response.message === 'redirect') {
        window.location.assign(response.url);
      } else if (response.message === 'success') {
        localStorage.setItem('token', response.token);
        localStorage.setItem('expiresAt', response.expiresAt);
        localStorage.setItem('user', JSON.stringify(response.user));
        toast({ title: 'Login Successful', status: 'success', duration: 3000 });
        setIsNavigating(true);
        setTimeout(() => navigate('/'), 1500);
      } else {
        setError(response.message || 'Login failed');
      }
    } catch (err) {
      console.error('Login error:', err.message);
      setError(err.message || 'An error occurred during login');
      // Password accepted but no new code went out: stay on the code screen so there is a way forward.
      if (err.data?.userId) openVerification(err.data, { sent: false, wait: err.data.retryAfter || 0 });
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyCode = async (e) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);
    try {
      const response = await authService.verifyCode(userId, code);
      if (response.message === '2fa_setup') {
        setTwoFAStep('setup');
        setSecret(response.secret);
        setIsVerificationStep(false);
      } else if (response.message === '2fa_required') {
        setTwoFAStep('verify');
        setIsVerificationStep(false);
      } else if (response.message === 'success') {
        localStorage.setItem('token', response.token);
        localStorage.setItem('expiresAt', response.expiresAt);
        localStorage.setItem('user', JSON.stringify(response.user));
        toast({ title: 'Login Successful', status: 'success', duration: 3000 });
        setIsNavigating(true);
        setTimeout(() => navigate('/'), 1500);
      } else {
        setError(response.message || 'Invalid verification code');
      }
    } catch (err) {
      console.error('Verification error:', err.message);
      setError(err.message || 'Error verifying code');
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendCode = async (resendUserId) => {
    setError('');
    try {
      const response = await authService.resendVerificationCode(resendUserId);
      setCodeSent(true);
      holdResend(response.resendAfter || RESEND_SECONDS);
      toast({ title: 'Verification code resent', status: 'success', duration: 3000 });
      return response;
    } catch (err) {
      console.error('Resend code error:', err.message);
      setError(err.message || 'Error resending verification code');
      holdResend(err.retryAfter || RESEND_SECONDS);
      throw err; // the button reads the wait time from it
    }
  };

  const handleVerify2FA = async (e) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);
    try {
      const response = await authService.verify2FA(userId, twoFACode);
      if (response.message === 'success') {
        localStorage.setItem('token', response.token);
        localStorage.setItem('expiresAt', response.expiresAt);
        localStorage.setItem('user', JSON.stringify(response.user));
        toast({ title: 'Login Successful', status: 'success', duration: 3000 });
        setIsNavigating(true);
        setTimeout(() => navigate('/'), 1500);
      } else {
        setError(response.message || 'Invalid 2FA code');
      }
    } catch (err) {
      console.error('2FA verification error:', err.message);
      setError(err.message || 'Error verifying 2FA');
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleSignIn = async (e) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);
    try {
      const emailParam = email && email.trim() ? email.trim() : null;
      const result = await authService.googleSignIn(emailParam);
      // Silent auth succeeded — user is already authenticated
      if (result && typeof result === 'object' && result.silentSuccess) {
        toast({ title: 'Login Successful', status: 'success', duration: 3000 });
        setIsNavigating(true);
        const currentUser = authService.getCurrentUser();
        const targetPath = currentUser?.role === 'SportsSecretary'
          ? '/sports-masterclass-dashboard'
          : '/';
        setTimeout(() => navigate(targetPath), 1500);
        return;
      }
      // Need OAuth redirect
      if (result) {
        window.location.assign(result);
      } else {
        setError('Failed to initiate Google Sign-In');
      }
    } catch (err) {
      console.error('Google Sign-In error:', err);
      setError(err.message || 'Error initiating Google Sign-In');
    } finally {
      setIsLoading(false);
    }
  };

  const getPasswordStrength = (password) => {
    if (password.length < 8) return 'weak';
    if (/^(?=.*[a-zA-Z])(?=.*\d)(?=.*[!@#$%^&*])/.test(password)) return 'strong';
    if (/^(?=.*[a-zA-Z])(?=.*\d)/.test(password)) return 'medium';
    return 'weak';
  };

  const handleForgotPasswordSubmit = async () => {
    setError('');
    setIsLoading(true);
    try {
      const response = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = await response.json();
      if (response.ok) {
        setResetUserId(data.userId);
        setForgotPasswordStep('enter_code');
        toast({ title: 'Verification code sent to your email', status: 'success', duration: 3000 });
        return data;
      }
      setError(data.message);
      return { retryAfter: data.retryAfter };
    } catch (err) {
      setError('Error sending verification code');
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyResetCode = async () => {
    setError('');
    setIsLoading(true);
    try {
      const response = await fetch('/api/auth/verify-reset-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, code }),
      });
      const data = await response.json();
      if (response.ok) {
        if (data.message === '2fa_required') {
          setForgotPasswordStep('enter_2fa');
        } else if (data.message === 'proceed_to_reset') {
          setResetToken(data.resetToken);
          setForgotPasswordStep('set_password');
        }
      } else {
        setError(data.message);
      }
    } catch (err) {
      setError('Error verifying code');
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyReset2FA = async () => {
    setError('');
    setIsLoading(true);
    try {
      const response = await fetch('/api/auth/verify-reset-2fa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: resetUserId, code: twoFACode }),
      });
      const data = await response.json();
      if (response.ok) {
        setResetToken(data.resetToken);
        setForgotPasswordStep('set_password');
      } else {
        setError(data.message);
      }
    } catch (err) {
      setError('Error verifying 2FA code');
    } finally {
      setIsLoading(false);
    }
  };

  const handleResetPassword = async () => {
    setError('');
    setIsLoading(true);
    try {
      const response = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resetToken, newPassword }),
      });
      const data = await response.json();
      if (response.ok) {
        toast({ title: 'Password reset successfully. Please login with your new credentials.', status: 'success', duration: 3000 });
        setForgotPasswordStep(null);
        setEmail('');
        setPassword('');
        setCode('');
        setTwoFACode('');
        setNewPassword('');
        setResetUserId(null);
        setResetToken(null);
      } else {
        setError(data.message);
      }
    } catch (err) {
      setError('Error resetting password');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Box
      h="100vh"
      w="100vw"
      display="flex"
      alignItems="center"
      justifyContent="center"
      bg={bgGradient}
      p={4}
    >
      <Card
        bg={bgColor}
        w={{ base: 'full', md: 'md' }}
        maxW="400px"
        boxShadow="xl"
        borderRadius="xl"
        border="1px solid"
        borderColor={borderColor}
        p={6}
      >
        <CardBody>
          <Stack spacing={6}>
            <Box textAlign="center">
              <Image
                src="/Images/FLAME.png"
                alt="FLAME Logo"
                mx="auto"
                mb={4}
                w="100px"
                h="100px"
              />
              <Heading size="lg" mb={2}>
                FLAME AMS
              </Heading>
              <Text color={textColor}>Please enter your credentials</Text>
            </Box>
            {error && (
              <Alert status="error" borderRadius="xl">
                <AlertIcon />
                {error}
              </Alert>
            )}
            {!isVerificationStep && !twoFAStep && !forgotPasswordStep ? (
              <Stack spacing={5}>
                <FormControl isRequired>
                  <FormLabel>Email</FormLabel>
                  <Input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Enter your email"
                    size="lg"
                    borderRadius="lg"
                    bg={bgColor}
                    borderColor={cmv1}
                    _hover={{ borderColor: cmv2 }}
                    _focus={{
                      borderColor: cmv3,
                      boxShadow: cmv4,
                    }}
                  />
                </FormControl>
                <FormControl>
                  <FormLabel>Password</FormLabel>
                  <InputGroup size="lg">
                    <Input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      borderRadius="lg"
                      bg={bgColor}
                      borderColor={cmv1}
                      _hover={{ borderColor: cmv2 }}
                      _focus={{
                        borderColor: cmv3,
                        boxShadow: cmv4,
                      }}
                    />
                    <InputRightElement>
                      <IconButton
                        variant="ghost"
                        onClick={() => setShowPassword(!showPassword)}
                        icon={showPassword ? <EyeSlashIcon className="h-5 w-5" /> : <EyeIcon className="h-5 w-5" />}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        color={cmv5}
                        _hover={{ bg: 'transparent', color: cmv6 }}
                      />
                    </InputRightElement>
                  </InputGroup>
                </FormControl>
                <Text textAlign="center">
                  <Button
                    variant="link"
                    colorScheme="vrv"
                    onClick={() => setForgotPasswordStep('enter_email')}
                  >
                    Forgot Password?
                  </Button>
                </Text>
                <Button
                  onClick={handleSubmit}
                  colorScheme="vrv"
                  size="lg"
                  isLoading={isLoading}
                  borderRadius="lg"
                  boxShadow="md"
                  _hover={{ transform: 'translateY(-1px)', boxShadow: 'lg' }}
                  _active={{ transform: 'translateY(0)', boxShadow: 'md' }}
                >
                  Login
                </Button>
                <Button
                  onClick={handleGoogleSignIn}
                  variant="outline"
                  size="lg"
                  bg="white"
                  borderRadius="md"
                  boxShadow="0 2px 8px rgba(0,0,0,0.1)"
                  borderColor="gray.300"
                  display="flex"
                  alignItems="center"
                  justifyContent="center"
                  fontWeight="normal"
                  fontSize="md"
                  px={4}
                  _hover={{ bg: 'gray.50', boxShadow: '0 2px 12px rgba(0,0,0,0.15)' }}
                  _active={{ bg: 'gray.100' }}
                >
                  <Image
                    src="/Images/Google__G__logo.svg"
                    alt="Google logo"
                    w="20px"
                    h="20px"
                    mr={2}
                  />
                  Sign in with Google
                </Button>
              </Stack>
            ) : isVerificationStep && useAuthenticator ? (
              <Stack spacing={5}>
                <Text textAlign="center">Enter the 6-digit code from your authenticator app.</Text>
                <FormControl isRequired>
                  <FormLabel>Authenticator Code</FormLabel>
                  <Input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={authenticatorCode}
                    onChange={(e) => setAuthenticatorCode(e.target.value)}
                    placeholder="Enter 6-digit code"
                    maxLength={6}
                    size="lg"
                    borderRadius="lg"
                    bg={bgColor}
                  />
                </FormControl>
                <Button
                  onClick={handleVerifyAuthenticator}
                  colorScheme="vrv"
                  size="lg"
                  isLoading={isLoading}
                  borderRadius="lg"
                >
                  Sign In
                </Button>
                <Button variant="link" colorScheme="vrv" size="sm" onClick={() => { setUseAuthenticator(false); setError(''); }}>
                  Use the emailed code instead
                </Button>
              </Stack>
            ) : isVerificationStep ? (
              <Stack spacing={5}>
                <Text textAlign="center">
                  {codeSent ? 'A verification code has been sent to ' : 'Enter the verification code for '}
                  <strong>{email}</strong>.
                </Text>
                <FormControl isRequired>
                  <FormLabel>Verification Code</FormLabel>
                  <Input
                    type="text"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="Enter 6-digit code"
                    maxLength={6}
                    size="lg"
                    borderRadius="lg"
                    bg={bgColor}
                  />
                </FormControl>
                <Button
                  onClick={handleVerifyCode}
                  colorScheme="vrv"
                  size="lg"
                  isLoading={isLoading}
                  borderRadius="lg"
                >
                  Verify Code
                </Button>
                <ResendCodeButton initialSeconds={resendSecondsLeft()} onResend={() => handleResendCode(userId)} />
                {fallbackTicket && (
                  <Button variant="link" colorScheme="vrv" size="sm" onClick={() => { setUseAuthenticator(true); setError(''); }}>
                    Use your authenticator app instead
                  </Button>
                )}
                <Button variant="link" colorScheme="vrv" size="sm" onClick={leaveVerification}>
                  Back to Login
                </Button>
              </Stack>
            ) : twoFAStep ? (
              <Stack spacing={5}>
                {twoFAStep === 'setup' && (
                  <Box display="flex" flexDirection="column" alignItems="center">
                    <Text>Scan this QR code with your authenticator app</Text>
                    <Box display="flex" justifyContent="center" width="100%">
                      <canvas ref={qrCanvasRef} />
                    </Box>
                  </Box>
                )}
                <Text textAlign="center">Enter your 2FA code</Text>
                <FormControl isRequired>
                  <FormLabel>2FA Code</FormLabel>
                  <Input
                    type="text"
                    value={twoFACode}
                    onChange={(e) => setTwoFACode(e.target.value)}
                    placeholder="Enter 6-digit code"
                    maxLength={6}
                    size="lg"
                    borderRadius="lg"
                    bg={bgColor}
                  />
                </FormControl>
                <Button
                  onClick={handleVerify2FA}
                  colorScheme="vrv"
                  size="lg"
                  isLoading={isLoading}
                  borderRadius="lg"
                >
                  Verify 2FA
                </Button>
              </Stack>
            ) : forgotPasswordStep === 'enter_email' ? (
              <Stack spacing={5}>
                <Text textAlign="center">Enter your email to reset your password</Text>
                <FormControl isRequired>
                  <FormLabel>Email</FormLabel>
                  <Input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Enter your email"
                    size="lg"
                    borderRadius="lg"
                    bg={bgColor}
                  />
                </FormControl>
                <Button
                  onClick={handleForgotPasswordSubmit}
                  colorScheme="vrv"
                  size="lg"
                  isLoading={isLoading}
                  borderRadius="lg"
                >
                  Send Verification Code
                </Button>
                <Button
                  variant="link"
                  colorScheme="vrv"
                  onClick={() => setForgotPasswordStep(null)}
                >
                  Back to Login
                </Button>
              </Stack>
            ) : forgotPasswordStep === 'enter_code' ? (
              <Stack spacing={5}>
                <Text textAlign="center">
                  A verification code has been sent to <strong>{email}</strong>.
                </Text>
                <FormControl isRequired>
                  <FormLabel>Verification Code</FormLabel>
                  <Input
                    type="text"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="Enter 6-digit code"
                    maxLength={6}
                    size="lg"
                    borderRadius="lg"
                    bg={bgColor}
                  />
                </FormControl>
                <Button
                  onClick={handleVerifyResetCode}
                  colorScheme="vrv"
                  size="lg"
                  isLoading={isLoading}
                  borderRadius="lg"
                >
                  Verify Code
                </Button>
                <ResendCodeButton onResend={handleForgotPasswordSubmit} />
                <Button
                  variant="link"
                  colorScheme="vrv"
                  onClick={() => setForgotPasswordStep(null)}
                >
                  Back to Login
                </Button>
              </Stack>
            ) : forgotPasswordStep === 'enter_2fa' ? (
              <Stack spacing={5}>
                <Text textAlign="center">Enter your 2FA code to proceed</Text>
                <FormControl isRequired>
                  <FormLabel>2FA Code</FormLabel>
                  <Input
                    type="text"
                    value={twoFACode}
                    onChange={(e) => setTwoFACode(e.target.value)}
                    placeholder="Enter 6-digit code"
                    maxLength={6}
                    size="lg"
                    borderRadius="lg"
                    bg={bgColor}
                  />
                </FormControl>
                <Button
                  onClick={handleVerifyReset2FA}
                  colorScheme="vrv"
                  size="lg"
                  isLoading={isLoading}
                  borderRadius="lg"
                >
                  Verify 2FA
                </Button>
                <Button
                  variant="link"
                  colorScheme="vrv"
                  onClick={() => setForgotPasswordStep(null)}
                >
                  Back to Login
                </Button>
              </Stack>
            ) : forgotPasswordStep === 'set_password' ? (
              <Stack spacing={5}>
                <Text textAlign="center">Set your new password</Text>
                <FormControl isRequired>
                  <FormLabel>New Password</FormLabel>
                  <InputGroup size="lg">
                    <Input
                      type={showPassword ? 'text' : 'password'}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Enter new password"
                      borderRadius="lg"
                      bg={bgColor}
                    />
                    <InputRightElement>
                      <IconButton
                        variant="ghost"
                        onClick={() => setShowPassword(!showPassword)}
                        icon={showPassword ? <EyeSlashIcon className="h-5 w-5" /> : <EyeIcon className="h-5 w-5" />}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        color={cmv5}
                        _hover={{ bg: 'transparent', color: cmv6 }}
                      />
                    </InputRightElement>
                  </InputGroup>
                  <Text fontSize="sm" color={textColor} mt={2}>
                    Password must be at least 8 characters long and include letters, numbers, and symbols.
                  </Text>
                  {newPassword && (
                    <Text
                      fontSize="sm"
                      color={
                        getPasswordStrength(newPassword) === 'weak'
                          ? 'red.500'
                          : getPasswordStrength(newPassword) === 'medium'
                            ? 'yellow.500'
                            : 'green.500'
                      }
                      mt={1}
                    >
                      Password Strength: {getPasswordStrength(newPassword)}
                    </Text>
                  )}
                </FormControl>
                <Button
                  onClick={handleResetPassword}
                  colorScheme="vrv"
                  size="lg"
                  isLoading={isLoading}
                  borderRadius="lg"
                >
                  Reset Password
                </Button>
                <Button
                  variant="link"
                  colorScheme="vrv"
                  onClick={() => setForgotPasswordStep(null)}
                >
                  Back to Login
                </Button>
              </Stack>
            ) : null}
          </Stack>
        </CardBody>
      </Card>
    </Box>
  );
}

export default Login;
