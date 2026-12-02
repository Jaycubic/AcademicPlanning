import PropTypes from 'prop-types'
import {
  Alert,
  AlertDescription,
  AlertIcon,
  AlertTitle,
  Box,
  Card,
  CardBody,
  CardHeader,
  Heading,
  SimpleGrid,
  Stat,
  StatLabel,
  StatNumber,
  Table,
  Tbody,
  Td,
  Text,
  Th,
  Thead,
  Tr,
} from '@chakra-ui/react'

export default function CreditsBreakdown({ credits }) {
  if (!credits) return null

  const { totalEarned, totalEnrolled, totalRequired, byRequirement = [] } = credits

  // No audit rows at all for this student's batch: say so instead of showing misleading zeros.
  const hasAuditData = totalEarned > 0 || totalEnrolled > 0 || byRequirement.length > 0
  if (!hasAuditData) {
    return (
      <Card borderRadius="xl" boxShadow="sm" borderWidth="1px" borderColor="gray.200">
        <CardHeader pb={2}>
          <Heading size="sm" color="gray.800">
            Credits Summary & Requirement Breakdown
          </Heading>
        </CardHeader>
        <CardBody>
          <Alert status="info" borderRadius="lg" alignItems="flex-start">
            <AlertIcon />
            <Box>
              <AlertTitle fontSize="sm">Degree progress audit is not available yet</AlertTitle>
              <AlertDescription fontSize="sm">
                No credits are recorded for you in the degree progress audit, so earned and enrolled credits cannot be shown. You can still raise a
                request; the Program Office will check your credits during review.
              </AlertDescription>
            </Box>
          </Alert>
        </CardBody>
      </Card>
    )
  }

  return (
    <Card borderRadius="xl" boxShadow="sm" borderWidth="1px" borderColor="gray.200">
      <CardHeader pb={2}>
        <Heading size="sm" color="gray.800">
          Credits Summary & Requirement Breakdown
        </Heading>
      </CardHeader>
      <CardBody>
        <SimpleGrid columns={{ base: 1, sm: totalRequired !== null && totalRequired !== undefined ? 3 : 2 }} spacing={4} mb={6}>
          <Box bg="green.50" p={4} borderRadius="lg" borderWidth="1px" borderColor="green.200">
            <Stat>
              <StatLabel fontSize="xs" fontWeight="bold" color="green.700" textTransform="uppercase">
                Credits Earned
              </StatLabel>
              <StatNumber fontSize="2xl" color="green.900" mt={1}>
                {totalEarned}
              </StatNumber>
            </Stat>
          </Box>
          <Box bg="blue.50" p={4} borderRadius="lg" borderWidth="1px" borderColor="blue.200">
            <Stat>
              <StatLabel fontSize="xs" fontWeight="bold" color="blue.700" textTransform="uppercase">
                Enrolled Now
              </StatLabel>
              <StatNumber fontSize="2xl" color="blue.900" mt={1}>
                {totalEnrolled}
              </StatNumber>
            </Stat>
          </Box>
          {totalRequired !== null && totalRequired !== undefined && (
            <Box bg="purple.50" p={4} borderRadius="lg" borderWidth="1px" borderColor="purple.200">
              <Stat>
                <StatLabel fontSize="xs" fontWeight="bold" color="purple.700" textTransform="uppercase">
                  Required Credits
                </StatLabel>
                <StatNumber fontSize="2xl" color="purple.900" mt={1}>
                  {totalRequired}
                </StatNumber>
              </Stat>
            </Box>
          )}
        </SimpleGrid>

        {byRequirement.length > 0 && (
          <Box overflowX="auto">
            <Text fontSize="xs" fontWeight="bold" color="gray.500" textTransform="uppercase" mb={2}>
              Credits by Requirement
            </Text>
            <Table size="sm" variant="simple">
              <Thead bg="gray.50">
                <Tr>
                  <Th>Requirement</Th>
                  <Th isNumeric>Earned</Th>
                  <Th isNumeric>Enrolled</Th>
                </Tr>
              </Thead>
              <Tbody>
                {byRequirement.map((req) => (
                  <Tr key={req.shortName}>
                    <Td fontWeight="medium">{req.shortName}</Td>
                    <Td isNumeric color="green.700" fontWeight="semibold">
                      {req.earned}
                    </Td>
                    <Td isNumeric color="blue.700" fontWeight="semibold">
                      {req.enrolled}
                    </Td>
                  </Tr>
                ))}
              </Tbody>
            </Table>
          </Box>
        )}
      </CardBody>
    </Card>
  )
}

CreditsBreakdown.propTypes = {
  credits: PropTypes.shape({
    totalEarned: PropTypes.number.isRequired,
    totalEnrolled: PropTypes.number.isRequired,
    totalRequired: PropTypes.number,
    byRequirement: PropTypes.arrayOf(
      PropTypes.shape({
        shortName: PropTypes.string.isRequired,
        earned: PropTypes.number.isRequired,
        enrolled: PropTypes.number.isRequired,
      })
    ),
  }),
}
