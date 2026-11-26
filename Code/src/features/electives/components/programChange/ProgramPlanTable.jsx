import { useState } from 'react'
import PropTypes from 'prop-types'
import {
  Accordion,
  AccordionButton,
  AccordionIcon,
  AccordionItem,
  AccordionPanel,
  Badge,
  Box,
  Button,
  Card,
  CardBody,
  CardHeader,
  Collapse,
  Heading,
  HStack,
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
  VStack,
} from '@chakra-ui/react'

function statusBadge(status) {
  switch (status) {
    case 'COMPLETED':
      return <Badge colorScheme="green">COMPLETED</Badge>
    case 'ENROLLED':
      return <Badge colorScheme="blue">ENROLLED</Badge>
    default:
      return <Badge colorScheme="gray">PENDING</Badge>
  }
}

function CourseTable({ courses, isMuted = false }) {
  if (!courses || courses.length === 0) {
    return (
      <Text fontSize="sm" color="gray.500" fontStyle="italic" py={2}>
        No courses in this category.
      </Text>
    )
  }

  return (
    <Table size="sm" variant="simple" color={isMuted ? 'gray.600' : 'inherit'}>
      <Thead bg={isMuted ? 'gray.100' : 'gray.50'}>
        <Tr>
          <Th>Code</Th>
          <Th>Title</Th>
          <Th isNumeric>Credits</Th>
          <Th>Status</Th>
        </Tr>
      </Thead>
      <Tbody>
        {courses.map((course) => (
          <Tr key={course.courseCode}>
            <Td fontWeight="semibold">{course.courseCode}</Td>
            <Td>{course.courseTitle || '—'}</Td>
            <Td isNumeric>{course.credits}</Td>
            <Td>{statusBadge(course.status)}</Td>
          </Tr>
        ))}
      </Tbody>
    </Table>
  )
}

CourseTable.propTypes = {
  courses: PropTypes.arrayOf(
    PropTypes.shape({
      courseCode: PropTypes.string.isRequired,
      courseTitle: PropTypes.string,
      credits: PropTypes.number.isRequired,
      status: PropTypes.string.isRequired,
    })
  ),
  isMuted: PropTypes.bool,
}

function YearAccordionItem({ yearItem }) {
  const [showElectives, setShowElectives] = useState(false)

  return (
    <AccordionItem border="1px" borderColor="gray.200" borderRadius="md" mb={3} overflow="hidden">
      <h3>
        <AccordionButton bg="gray.50" _hover={{ bg: 'gray.100' }} py={3}>
          <HStack flex="1" textAlign="left" spacing={3}>
            <Text fontWeight="bold" fontSize="md">
              {yearItem.label}
            </Text>
            {yearItem.isCatchUp && (
              <Badge colorScheme="orange" px={2} py={0.5} borderRadius="md">
                Catch-up
              </Badge>
            )}
            {yearItem.isCurrent && (
              <Badge colorScheme="blue" px={2} py={0.5} borderRadius="md">
                Current year
              </Badge>
            )}
          </HStack>
          <HStack spacing={4}>
            <Text fontSize="sm" fontWeight="semibold" color="gray.700">
              Core {yearItem.coreCredits} cr
            </Text>
            <AccordionIcon />
          </HStack>
        </AccordionButton>
      </h3>
      <AccordionPanel pb={4} pt={2}>
        <VStack align="stretch" spacing={4}>
          <Box>
            <Text fontSize="xs" fontWeight="bold" color="gray.500" textTransform="uppercase" mb={2}>
              Core Courses ({yearItem.core?.length || 0})
            </Text>
            <CourseTable courses={yearItem.core} />
          </Box>

          <Box pt={2} borderTopWidth="1px" borderColor="gray.100">
            <Button
              size="xs"
              variant="outline"
              colorScheme="gray"
              onClick={() => setShowElectives(!showElectives)}
              mb={2}
            >
              {showElectives ? 'Hide' : 'Show'} Electives ({yearItem.electives?.length || 0}) — {yearItem.electiveCredits} cr
            </Button>
            <Collapse in={showElectives} animateOpacity>
              <Box p={2} bg="gray.50" borderRadius="md">
                <CourseTable courses={yearItem.electives} isMuted />
              </Box>
            </Collapse>
          </Box>
        </VStack>
      </AccordionPanel>
    </AccordionItem>
  )
}

YearAccordionItem.propTypes = {
  yearItem: PropTypes.shape({
    label: PropTypes.string.isRequired,
    isCatchUp: PropTypes.bool.isRequired,
    isCurrent: PropTypes.bool.isRequired,
    coreCredits: PropTypes.number.isRequired,
    electiveCredits: PropTypes.number.isRequired,
    core: PropTypes.array,
    electives: PropTypes.array,
  }).isRequired,
}

export default function ProgramPlanTable({ plan }) {
  if (!plan) return null

  const { name, kind, totals, years = [] } = plan

  // Calculate default expanded indices (isCatchUp or isCurrent)
  const defaultIndices = years
    .map((y, idx) => (y.isCatchUp || y.isCurrent ? idx : -1))
    .filter((idx) => idx !== -1)

  return (
    <Card borderRadius="xl" boxShadow="sm" borderWidth="1px" borderColor="gray.200" mb={6}>
      <CardHeader pb={2}>
        <Heading size="md" color="blue.900">
          {kind} — {name}
        </Heading>
      </CardHeader>
      <CardBody>
        {totals && (
          <SimpleGrid columns={{ base: 2, md: 4 }} spacing={4} mb={6}>
            <Box bg="blue.50" p={3} borderRadius="lg" borderWidth="1px" borderColor="blue.100">
              <Stat>
                <StatLabel fontSize="xs" fontWeight="bold" color="blue.700" textTransform="uppercase">
                  Core Credits
                </StatLabel>
                <StatNumber fontSize="xl" color="blue.900">
                  {totals.coreCredits}
                </StatNumber>
              </Stat>
            </Box>
            <Box bg="green.50" p={3} borderRadius="lg" borderWidth="1px" borderColor="green.100">
              <Stat>
                <StatLabel fontSize="xs" fontWeight="bold" color="green.700" textTransform="uppercase">
                  Core Completed
                </StatLabel>
                <StatNumber fontSize="xl" color="green.900">
                  {totals.coreCreditsCompleted}
                </StatNumber>
              </Stat>
            </Box>
            <Box bg="cyan.50" p={3} borderRadius="lg" borderWidth="1px" borderColor="cyan.100">
              <Stat>
                <StatLabel fontSize="xs" fontWeight="bold" color="cyan.700" textTransform="uppercase">
                  Core Enrolled
                </StatLabel>
                <StatNumber fontSize="xl" color="cyan.900">
                  {totals.coreCreditsEnrolled}
                </StatNumber>
              </Stat>
            </Box>
            <Box bg="purple.50" p={3} borderRadius="lg" borderWidth="1px" borderColor="purple.100">
              <Stat>
                <StatLabel fontSize="xs" fontWeight="bold" color="purple.700" textTransform="uppercase">
                  Core Remaining
                </StatLabel>
                <StatNumber fontSize="xl" color="purple.900">
                  {totals.coreCreditsRemaining}
                </StatNumber>
              </Stat>
            </Box>
          </SimpleGrid>
        )}

        <Accordion allowMultiple defaultIndex={defaultIndices}>
          {years.map((yearItem, idx) => (
            <YearAccordionItem key={yearItem.year ?? `no-year-${idx}`} yearItem={yearItem} />
          ))}
        </Accordion>
      </CardBody>
    </Card>
  )
}

ProgramPlanTable.propTypes = {
  plan: PropTypes.shape({
    name: PropTypes.string.isRequired,
    kind: PropTypes.string.isRequired,
    totals: PropTypes.shape({
      coreCredits: PropTypes.number.isRequired,
      electiveCredits: PropTypes.number.isRequired,
      coreCreditsCompleted: PropTypes.number.isRequired,
      coreCreditsEnrolled: PropTypes.number.isRequired,
      coreCreditsRemaining: PropTypes.number.isRequired,
    }),
    years: PropTypes.arrayOf(
      PropTypes.shape({
        year: PropTypes.number,
        label: PropTypes.string.isRequired,
        isCatchUp: PropTypes.bool.isRequired,
        isCurrent: PropTypes.bool.isRequired,
        coreCredits: PropTypes.number.isRequired,
        electiveCredits: PropTypes.number.isRequired,
      })
    ),
  }),
}
