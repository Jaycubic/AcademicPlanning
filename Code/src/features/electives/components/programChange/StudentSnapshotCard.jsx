import PropTypes from 'prop-types'
import {
  Badge,
  Box,
  Card,
  CardBody,
  CardHeader,
  Heading,
  HStack,
  SimpleGrid,
  Text,
  VStack,
} from '@chakra-ui/react'

export default function StudentSnapshotCard({ snapshot }) {
  if (!snapshot || !snapshot.student) return null

  const { student } = snapshot
  const currentYearDisplay =
    student.currentYear !== null && student.currentYear !== undefined
      ? `Year ${student.currentYear}`
      : 'Not available'

  const hasSecondMajor = Boolean(student.secondaryMajor && student.secondaryMajor.trim())
  const minorDisplay = student.minor && student.minor.trim() ? student.minor : 'Undeclared Minor'

  return (
    <Card borderRadius="xl" boxShadow="sm" borderWidth="1px" borderColor="gray.200">
      <CardHeader pb={2}>
        <HStack justify="space-between" align="center" wrap="wrap">
          <VStack align="start" spacing={0}>
            <Heading size="md" color="gray.800">
              {student.name || student.studentId}
            </Heading>
            <Text fontSize="sm" color="gray.500">
              ID: {student.studentId} {student.email ? `• ${student.email}` : ''}
            </Text>
          </VStack>
          <HStack spacing={2}>
            <Badge colorScheme="purple" fontSize="0.8em" px={2} py={0.5} borderRadius="md">
              Batch: {student.batch}
            </Badge>
            <Badge colorScheme="blue" fontSize="0.8em" px={2} py={0.5} borderRadius="md">
              {currentYearDisplay}
            </Badge>
            {student.cgpa !== null && student.cgpa !== undefined && (
              <Badge colorScheme="green" fontSize="0.8em" px={2} py={0.5} borderRadius="md">
                CGPA: {Number(student.cgpa).toFixed(2)}
              </Badge>
            )}
          </HStack>
        </HStack>
      </CardHeader>
      <CardBody pt={2}>
        <SimpleGrid columns={{ base: 1, md: hasSecondMajor ? 3 : 2 }} spacing={4} bg="gray.50" p={4} borderRadius="lg">
          <Box>
            <Text fontSize="xs" fontWeight="bold" textTransform="uppercase" color="gray.500">
              Current Major
            </Text>
            <Text fontSize="md" fontWeight="semibold" color="gray.800" mt={1}>
              {student.major || '—'}
            </Text>
          </Box>
          {hasSecondMajor && (
            <Box>
              <Text fontSize="xs" fontWeight="bold" textTransform="uppercase" color="gray.500">
                Current 2nd Major
              </Text>
              <Text fontSize="md" fontWeight="semibold" color="gray.800" mt={1}>
                {student.secondaryMajor}
              </Text>
            </Box>
          )}
          <Box>
            <Text fontSize="xs" fontWeight="bold" textTransform="uppercase" color="gray.500">
              Current Minor
            </Text>
            <Text fontSize="md" fontWeight="semibold" color="gray.800" mt={1}>
              {minorDisplay}
            </Text>
          </Box>
        </SimpleGrid>
      </CardBody>
    </Card>
  )
}

StudentSnapshotCard.propTypes = {
  snapshot: PropTypes.shape({
    student: PropTypes.shape({
      studentId: PropTypes.string.isRequired,
      name: PropTypes.string,
      email: PropTypes.string,
      batch: PropTypes.string.isRequired,
      currentYear: PropTypes.number,
      cgpa: PropTypes.number,
      major: PropTypes.string,
      secondaryMajor: PropTypes.string,
      minor: PropTypes.string,
    }),
  }),
}
