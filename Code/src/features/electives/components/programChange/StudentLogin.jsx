import { useEffect, useState } from 'react'
import PropTypes from 'prop-types'
import {
  Box,
  Button,
  Card,
  CardBody,
  CardHeader,
  FormControl,
  FormLabel,
  Heading,
  HStack,
  Input,
  Text,
  useToast,
  VStack,
} from '@chakra-ui/react'
import axios from 'axios'
import { ELECTIVES_AUTH_API, messageFromError } from '../../utils/programChangeApi'
import { saveSessionToken } from '../../utils/electivesSessionToken'

// The emailed code is 8 digits (rust-electives-service: format!("{:08}") and verify requires len == 8).
const CODE_LENGTH = 8

export default function StudentLogin({ onSignedIn }) {
  const toast = useToast()
  const [studentId, setStudentId] = useState('')
  const [challengeId, setChallengeId] = useState('')
  const [code, setCode] = useState('')
  const [resendSeconds, setResendSeconds] = useState(0)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!challengeId || resendSeconds <= 0) return undefined
    const timer = window.setInterval(() => {
      setResendSeconds((s) => {
        if (s <= 1) {
          window.clearInterval(timer)
          return 0
        }
        return s - 1
      })
    }, 1000)
    return () => window.clearInterval(timer)
  }, [challengeId, resendSeconds])

  const handleRequestCode = async (e, resend = false) => {
    if (e) e.preventDefault()
    if (!studentId.trim()) return
    setBusy(true)
    try {
      const response = await axios.post(`${ELECTIVES_AUTH_API}/auth/request-code`, {
        studentId: studentId.trim(),
        resend,
      })
      setChallengeId(response.data?.data?.challengeId)
      setCode('')
      setResendSeconds(Math.max(0, Number(response.data?.data?.resendAfterSeconds) || 60))
      toast({
        status: 'info',
        title: resend ? 'New code requested' : 'Verification code sent',
        description: `Please check your university email for the ${CODE_LENGTH}-digit code. It stays valid for 5 minutes.`,
        duration: 5000,
        isClosable: true,
      })
    } catch (err) {
      toast({ status: 'error', title: messageFromError(err), isClosable: true })
    } finally {
      setBusy(false)
    }
  }

  const handleVerifyCode = async (e) => {
    e.preventDefault()
    if (code.length !== CODE_LENGTH || !challengeId) return
    setBusy(true)
    try {
      const response = await axios.post(`${ELECTIVES_AUTH_API}/auth/verify-code`, {
        studentId: studentId.trim(),
        challengeId,
        code,
      })
      const token = response.data?.data?.sessionToken
      if (token) {
        saveSessionToken(token)
      }
      toast({
        status: 'success',
        title: 'Signed in successfully',
        duration: 3000,
        isClosable: true,
      })
      if (onSignedIn) onSignedIn()
    } catch (err) {
      toast({ status: 'error', title: messageFromError(err), isClosable: true })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card maxW="md" mx="auto" borderRadius="2xl" border="1px solid" borderColor="gray.100" boxShadow="0 10px 30px rgba(0, 0, 0, 0.08)" bg="white">
      <CardHeader pb={2}>
        <Heading size="md" color="#1e3a8a">
          Student Sign In
        </Heading>
        <Text fontSize="sm" color="gray.600" mt={1}>
          Enter your Student ID to receive a verification code on your student email.
        </Text>
      </CardHeader>
      <CardBody>
        {!challengeId ? (
          <form onSubmit={(e) => handleRequestCode(e, false)}>
            <VStack spacing={4} align="stretch">
              <FormControl isRequired>
                <FormLabel fontSize="sm">Student ID</FormLabel>
                <Input
                  placeholder="e.g. 20220101"
                  value={studentId}
                  onChange={(e) => setStudentId(e.target.value)}
                  autoFocus
                />
              </FormControl>
              <Button
                type="submit"
                colorScheme="blue"
                bg="linear-gradient(135deg, #1e3a8a, #2563EB)"
                _hover={{ bg: '#1d4ed8' }}
                h="48px"
                borderRadius="xl"
                isLoading={busy}
                loadingText="Sending code..."
                w="full"
              >
                Send Verification Code
              </Button>
            </VStack>
          </form>
        ) : (
          <form onSubmit={handleVerifyCode}>
            <VStack spacing={4} align="stretch">
              <Box bg="blue.50" p={3} borderRadius="md">
                <Text fontSize="sm" color="blue.800">
                  Code sent for student <strong>{studentId}</strong>
                </Text>
              </Box>
              <FormControl isRequired>
                <FormLabel fontSize="sm">{CODE_LENGTH}-digit Verification Code</FormLabel>
                <Input
                  placeholder="12345678"
                  value={code}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  size="lg"
                  textAlign="center"
                  letterSpacing="widest"
                  fontSize="xl"
                  fontWeight="bold"
                  focusBorderColor="blue.500"
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, CODE_LENGTH))}
                  autoFocus
                />
              </FormControl>
              <Button
                type="submit"
                colorScheme="blue"
                bg="linear-gradient(135deg, #1e3a8a, #2563EB)"
                _hover={{ bg: '#1d4ed8' }}
                h="48px"
                borderRadius="xl"
                isDisabled={code.length !== CODE_LENGTH}
                isLoading={busy}
                loadingText="Verifying..."
                w="full"
              >
                Verify & Sign In
              </Button>
              <HStack justify="space-between" pt={2}>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setChallengeId('')
                    setCode('')
                  }}
                >
                  Change Student ID
                </Button>
                <Button
                  size="sm"
                  variant="link"
                  colorScheme="blue"
                  isDisabled={resendSeconds > 0 || busy}
                  onClick={(e) => handleRequestCode(e, true)}
                >
                  {resendSeconds > 0 ? `Resend in ${resendSeconds}s` : 'Resend Code'}
                </Button>
              </HStack>
            </VStack>
          </form>
        )}
      </CardBody>
    </Card>
  )
}

StudentLogin.propTypes = {
  onSignedIn: PropTypes.func.isRequired,
}
