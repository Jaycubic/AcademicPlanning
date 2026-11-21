import { useCallback, useEffect, useState } from 'react'
import PropTypes from 'prop-types'
import {
  Badge,
  Box,
  Button,
  Card,
  CardBody,
  CardHeader,
  Flex,
  FormControl,
  FormLabel,
  Heading,
  HStack,
  Modal,
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalFooter,
  ModalHeader,
  ModalOverlay,
  Spinner,
  Table,
  Tbody,
  Td,
  Text,
  Textarea,
  Th,
  Thead,
  Tr,
  useDisclosure,
  useToast,
  VStack,
} from '@chakra-ui/react'
import { staffApi, adminApi } from '../../services/programChangeService'
import StudentSnapshotCard from './StudentSnapshotCard'
import CreditsBreakdown from './CreditsBreakdown'
import ProgramPlanTable from './ProgramPlanTable'
import ApprovalTimeline from './ApprovalTimeline'

export default function RequestReviewPanel({
  requestId,
  onVoted,
  isAdmin = false,
  onApplied,
}) {
  const toast = useToast()
  const [loading, setLoading] = useState(true)
  const [detail, setDetail] = useState(null)
  const [comment, setComment] = useState('')
  const [voteBusy, setVoteBusy] = useState(false)

  // Mark applied modal state
  const {
    isOpen: isAppliedOpen,
    onOpen: onAppliedOpen,
    onClose: onAppliedClose,
  } = useDisclosure()
  const [appliedNote, setAppliedNote] = useState('')
  const [applyBusy, setApplyBusy] = useState(false)

  const loadDetail = useCallback(async () => {
    if (!requestId) return
    setLoading(true)
    try {
      const data = isAdmin
        ? await adminApi.getRequest(requestId)
        : await staffApi.getRequest(requestId)
      setDetail(data)
    } catch (err) {
      toast({
        status: 'error',
        title: err?.response?.data?.error?.message || err?.message || 'Failed to load request details',
      })
    } finally {
      setLoading(false)
    }
  }, [requestId, isAdmin, toast])

  useEffect(() => {
    loadDetail()
  }, [loadDetail])

  const handleVote = async (decision) => {
    if (decision === 'REJECT' && !comment.trim()) {
      toast({ status: 'warning', title: 'Please provide a comment when rejecting' })
      return
    }
    setVoteBusy(true)
    try {
      await staffApi.vote(requestId, {
        decision,
        comment: comment.trim() || null,
      })
      toast({ status: 'success', title: `Vote (${decision}) recorded successfully` })
      setComment('')
      if (onVoted) onVoted()
      await loadDetail()
    } catch (err) {
      toast({
        status: 'error',
        title: err?.response?.data?.error?.message || err?.message || 'Failed to record vote',
      })
    } finally {
      setVoteBusy(false)
    }
  }

  const handleMarkApplied = async () => {
    setApplyBusy(true)
    try {
      await adminApi.markApplied(requestId, appliedNote.trim() || null)
      toast({ status: 'success', title: 'Request marked as APPLIED' })
      onAppliedClose()
      setAppliedNote('')
      if (onApplied) onApplied()
      await loadDetail()
    } catch (err) {
      toast({
        status: 'error',
        title: err?.response?.data?.error?.message || err?.message || 'Failed to mark applied',
      })
    } finally {
      setApplyBusy(false)
    }
  }

  if (loading && !detail) {
    return (
      <Flex justify="center" align="center" py={20}>
        <Spinner size="lg" color="blue.500" />
      </Flex>
    )
  }

  if (!detail) {
    return (
      <Box p={4}>
        <Text color="gray.500">No request selected or not found.</Text>
      </Box>
    )
  }

  return (
    <VStack spacing={6} align="stretch" pb={8}>
      {/* 1. Request Header & Reason */}
      <Card borderRadius="xl" boxShadow="sm" borderWidth="1px" borderColor="gray.200">
        <CardHeader pb={2}>
          <HStack justify="space-between" align="center" wrap="wrap">
            <Box>
              <Heading size="md" color="blue.900">
                {detail.requestNo}
              </Heading>
              <Text fontSize="xs" color="gray.500" mt={1}>
                Submitted on {new Date(detail.submittedAt).toLocaleString()}
              </Text>
            </Box>
            <Badge
              fontSize="0.9em"
              px={3}
              py={1}
              borderRadius="md"
              colorScheme={
                detail.status === 'APPROVED'
                  ? 'green'
                  : detail.status === 'REJECTED'
                  ? 'red'
                  : detail.status === 'APPLIED'
                  ? 'purple'
                  : detail.status === 'WITHDRAWN'
                  ? 'orange'
                  : 'blue'
              }
            >
              {detail.status}
            </Badge>
          </HStack>
        </CardHeader>
        <CardBody>
          <VStack align="stretch" spacing={3}>
            <Box bg="gray.50" p={3} borderRadius="md">
              <Text fontSize="xs" fontWeight="bold" textTransform="uppercase" color="gray.500">
                Requested Change ({detail.changeType})
              </Text>
              <Text fontSize="sm" mt={1}>
                {detail.requestedMajor && (
                  <span>
                    <strong>New Major:</strong> {detail.requestedMajor}{' '}
                  </span>
                )}
                {detail.requestedMinor && (
                  <span>
                    <strong>New Minor:</strong> {detail.requestedMinor}
                  </span>
                )}
              </Text>
            </Box>
            <Box bg="gray.50" p={3} borderRadius="md">
              <Text fontSize="xs" fontWeight="bold" textTransform="uppercase" color="gray.500">
                Student Reason
              </Text>
              <Text fontSize="sm" mt={1} whiteSpace="pre-wrap">
                {detail.reason}
              </Text>
            </Box>
            {detail.appliedNote && (
              <Box bg="purple.50" p={3} borderRadius="md" borderWidth="1px" borderColor="purple.200">
                <Text fontSize="xs" fontWeight="bold" textTransform="uppercase" color="purple.700">
                  Applied Note (Registrar)
                </Text>
                <Text fontSize="sm" color="purple.900" mt={1}>
                  {detail.appliedNote}
                </Text>
              </Box>
            )}
          </VStack>
        </CardBody>
      </Card>

      {/* 2. Snapshot & Credits */}
      <Box>
        <Heading size="sm" color="gray.700" mb={3}>
          Academic Snapshot
        </Heading>
        <VStack spacing={4} align="stretch">
          <StudentSnapshotCard snapshot={detail.snapshot} />
          <CreditsBreakdown credits={detail.snapshot?.credits} />
        </VStack>
      </Box>

      {/* 3. Program Plans */}
      <Box>
        <Heading size="sm" color="gray.700" mb={3}>
          Proposed Course Plan
        </Heading>
        {detail.proposal?.major && <ProgramPlanTable plan={detail.proposal.major} />}
        {detail.proposal?.minor && <ProgramPlanTable plan={detail.proposal.minor} />}
      </Box>

      {/* 4. Approval Timeline & Votes List */}
      <Box>
        <ApprovalTimeline steps={detail.steps} status={detail.status} />

        <Card borderRadius="xl" boxShadow="sm" borderWidth="1px" borderColor="gray.200" mt={4}>
          <CardHeader pb={2}>
            <Heading size="sm" color="gray.800">
              Votes Cast ({detail.votes?.length || 0})
            </Heading>
          </CardHeader>
          <CardBody>
            {!detail.votes || detail.votes.length === 0 ? (
              <Text fontSize="sm" color="gray.500" fontStyle="italic">
                No votes cast yet.
              </Text>
            ) : (
              <Table size="sm" variant="simple">
                <Thead bg="gray.50">
                  <Tr>
                    <Th>Approver</Th>
                    <Th>Decision</Th>
                    <Th>Comment</Th>
                    <Th>Time</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {detail.votes.map((v, i) => (
                    <Tr key={i}>
                      <Td fontWeight="semibold">{v.voterName}</Td>
                      <Td>
                        <Badge colorScheme={v.decision === 'APPROVE' ? 'green' : 'red'}>
                          {v.decision}
                        </Badge>
                      </Td>
                      <Td maxW="250px" whiteSpace="pre-wrap">
                        {v.comment || '—'}
                      </Td>
                      <Td fontSize="xs" color="gray.500">
                        {new Date(v.votedAt).toLocaleString()}
                      </Td>
                    </Tr>
                  ))}
                </Tbody>
              </Table>
            )}
          </CardBody>
        </Card>
      </Box>

      {/* 5. Voting Controls (if canVote) */}
      {detail.canVote && (
        <Card borderRadius="xl" boxShadow="md" borderWidth="2px" borderColor="blue.400" bg="blue.50">
          <CardHeader pb={2}>
            <Heading size="sm" color="blue.900">
              Cast Your Vote
            </Heading>
            <Text fontSize="xs" color="blue.700">
              You are an active approver for the current step.
            </Text>
          </CardHeader>
          <CardBody>
            <VStack spacing={4} align="stretch">
              <FormControl>
                <FormLabel fontSize="sm" fontWeight="bold">
                  Decision Comment (Required when rejecting)
                </FormLabel>
                <Textarea
                  placeholder="Enter comments or explanation for your vote..."
                  bg="white"
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  rows={3}
                  maxLength={2000}
                />
              </FormControl>
              <HStack justify="flex-end" spacing={4}>
                <Button
                  colorScheme="red"
                  isLoading={voteBusy}
                  isDisabled={!comment.trim()}
                  onClick={() => handleVote('REJECT')}
                >
                  Reject
                </Button>
                <Button
                  colorScheme="green"
                  isLoading={voteBusy}
                  onClick={() => handleVote('APPROVE')}
                >
                  Approve
                </Button>
              </HStack>
            </VStack>
          </CardBody>
        </Card>
      )}

      {/* 6. Admin Mark as Applied Button */}
      {isAdmin && detail.status === 'APPROVED' && (
        <Box pt={2}>
          <Button colorScheme="purple" w="full" size="lg" onClick={onAppliedOpen}>
            Mark as Applied in ERP / Source System
          </Button>
        </Box>
      )}

      {/* Mark Applied Modal */}
      <Modal isOpen={isAppliedOpen} onClose={onAppliedClose}>
        <ModalOverlay />
        <ModalContent>
          <ModalHeader>Mark Request as Applied</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            <Text fontSize="sm" color="gray.600" mb={4}>
              Confirm that the student record has been updated in the source ERP system.
              This system does not modify student records directly.
            </Text>
            <FormControl>
              <FormLabel fontSize="sm">Note (Optional)</FormLabel>
              <Textarea
                placeholder="e.g. Updated in Cvue / ERP system by Registrar on date..."
                value={appliedNote}
                onChange={(e) => setAppliedNote(e.target.value)}
                rows={3}
              />
            </FormControl>
          </ModalBody>
          <ModalFooter>
            <Button variant="ghost" mr={3} onClick={onAppliedClose}>
              Cancel
            </Button>
            <Button colorScheme="purple" isLoading={applyBusy} onClick={handleMarkApplied}>
              Confirm Mark Applied
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </VStack>
  )
}

RequestReviewPanel.propTypes = {
  requestId: PropTypes.string,
  onVoted: PropTypes.func,
  isAdmin: PropTypes.bool,
  onApplied: PropTypes.func,
}
