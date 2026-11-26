import PropTypes from 'prop-types'
import {
  Badge,
  Box,
  Card,
  CardBody,
  CardHeader,
  Heading,
  HStack,
  Text,
  VStack,
} from '@chakra-ui/react'

function stepStateBadge(state) {
  switch (state) {
    case 'ACTIVE':
      return <Badge colorScheme="blue">ACTIVE</Badge>
    case 'PASSED':
      return <Badge colorScheme="green">PASSED</Badge>
    case 'FAILED':
      return <Badge colorScheme="red">FAILED</Badge>
    case 'SKIPPED':
      return <Badge colorScheme="gray">SKIPPED</Badge>
    default:
      return <Badge colorScheme="gray">WAITING</Badge>
  }
}

export default function ApprovalTimeline({ steps, status }) {
  if (!steps || steps.length === 0) return null

  return (
    <Card borderRadius="xl" boxShadow="sm" borderWidth="1px" borderColor="gray.200" mb={6}>
      <CardHeader pb={2}>
        <HStack justify="space-between" align="center">
          <Heading size="md" color="gray.800">
            Approval Progress
          </Heading>
          {status && (
            <Badge
              fontSize="0.85em"
              px={3}
              py={1}
              borderRadius="full"
              colorScheme={
                status === 'APPROVED'
                  ? 'green'
                  : status === 'REJECTED'
                  ? 'red'
                  : status === 'APPLIED'
                  ? 'purple'
                  : status === 'WITHDRAWN'
                  ? 'orange'
                  : 'blue'
              }
            >
              Request: {status}
            </Badge>
          )}
        </HStack>
      </CardHeader>
      <CardBody>
        <VStack align="stretch" spacing={4} position="relative">
          {steps.map((step, idx) => (
            <Box
              key={step.stepOrder || idx}
              p={4}
              bg={step.state === 'ACTIVE' ? 'blue.50' : 'gray.50'}
              borderRadius="lg"
              borderWidth="1px"
              borderColor={step.state === 'ACTIVE' ? 'blue.300' : 'gray.200'}
              position="relative"
            >
              <HStack justify="space-between" align="start" wrap="wrap" spacing={2} mb={1}>
                <HStack spacing={2}>
                  <Text fontWeight="bold" color="gray.800">
                    Step {step.stepOrder}: {step.name}
                  </Text>
                  {step.finalAuthority && (
                    <Badge colorScheme="purple" variant="solid" fontSize="xs">
                      Final decision
                    </Badge>
                  )}
                </HStack>
                {stepStateBadge(step.state)}
              </HStack>
              <Text fontSize="sm" color="gray.600">
                Approver Pool: <strong>{step.poolName}</strong>
              </Text>
              <Text fontSize="sm" color="gray.700" mt={1}>
                {step.approvals} of {step.requiredCount} approvals needed (pool of {step.poolSize})
              </Text>
            </Box>
          ))}
        </VStack>
      </CardBody>
    </Card>
  )
}

ApprovalTimeline.propTypes = {
  steps: PropTypes.arrayOf(
    PropTypes.shape({
      stepOrder: PropTypes.number.isRequired,
      name: PropTypes.string.isRequired,
      poolName: PropTypes.string.isRequired,
      ruleType: PropTypes.string.isRequired,
      percent: PropTypes.number,
      requiredCount: PropTypes.number.isRequired,
      finalAuthority: PropTypes.bool.isRequired,
      state: PropTypes.string.isRequired,
      approvals: PropTypes.number.isRequired,
      rejections: PropTypes.number.isRequired,
      poolSize: PropTypes.number.isRequired,
    })
  ).isRequired,
  status: PropTypes.string,
}
