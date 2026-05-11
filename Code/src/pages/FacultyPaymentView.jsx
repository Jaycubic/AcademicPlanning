// src/pages/FacultyPaymentView.jsx
import React, { useState, useEffect } from 'react';
import {
  Box, Table, Thead, Tbody, Tr, Th, Td,
  Flex, Text, Card, useToast, useColorModeValue,
  useBreakpointValue, Stack, Badge, Skeleton, HStack,
  Tabs, TabList, Tab, TabPanels, TabPanel,
} from '@chakra-ui/react';
import { TableVirtuoso } from 'react-virtuoso';
import { visitingFacultyPaymentService } from '../services/visitingFacultyPaymentService';

// ── Shimmer skeleton ──────────────────────────────────────────────────────────
const Shimmer = () => (
  <Box position="absolute" top={0} left="-150%" height="100%" width="150%"
    background="linear-gradient(90deg,transparent,rgba(255,255,255,0.4),transparent)"
    animation="shimmer 2s infinite" />
);
const SkeletonRow = ({ cols = 8 }) => (
  <Tr>
    {[...Array(cols)].map((_, i) => (
      <Td key={i} borderColor="gray.200">
        <Box position="relative" overflow="hidden" borderRadius="md">
          <Skeleton height="20px" /><Shimmer />
        </Box>
      </Td>
    ))}
  </Tr>
);

// ── Column definitions ────────────────────────────────────────────────────────

// Course Details tab — static/reference information about the course
const COURSE_DETAIL_COLS = [
  { key: 'faculty_name',           label: 'Faculty Name' },
  { key: 'name_as_per_bank',       label: 'Name as per Bank' },
  { key: 'semester',               label: 'Semester' },
  { key: 'course_code',            label: 'Course Code' },
  { key: 'section',                label: 'Section' },
  { key: 'course_offering_id',     label: 'Course Offering ID' },
  { key: 'academic_year',          label: 'Academic Year' },
  { key: 'reference_number',       label: 'Reference Number' },
  { key: 'course_title',           label: 'Course Title' },
  { key: 'ug_pg',                  label: 'UG/PG' },
  { key: 'area',                   label: 'Area' },
  { key: 'duration',               label: 'Duration' },
  { key: 'course_level',           label: 'Course Level' },
  { key: 'credits',                label: 'Credits' },
  { key: 'sessions',               label: 'Sessions Planned' },
  { key: 'min_sessions',           label: 'Min Sessions' },
  { key: 'honorarium_per_session', label: 'Honorarium Per Session' },
  { key: 'honorarium',             label: 'Honorarium' },
  { key: 'convenience',            label: 'Convenience' },
  { key: 'gst_applicable',         label: 'GST Applicable' },
  { key: 'signing_authority',      label: 'Signing Authorities Name' },
  { key: 'designation',            label: 'Designation' },
  { key: 'school',                 label: 'School' },
  { key: 'program_manager',        label: 'Program Manager' },
];

// Course Payment tab — payment transaction data (partial first, then final)
const COURSE_PAYMENT_COLS = [
  { key: 'sn',                        label: 'S.N.' },
  { key: 'payment_date',              label: 'Payment Date' },
  { key: 'faculty_name',              label: 'Faculty Name' },
  { key: 'name_as_per_bank',          label: 'Name as per Bank record' },
  { key: 'semester',                  label: 'Semester' },
  { key: 'course_code',               label: 'Course Code' },
  { key: 'section',                   label: 'Section' },
  { key: 'course_offering_id',        label: 'Course Offering ID' },
  { key: 'academic_year',             label: 'Academic Year' },
  { key: 'reference_number',          label: 'Reference Number' },
  { key: 'course_title',              label: 'Course Title' },
  { key: 'ug_pg',                     label: 'Undergraduate/Postgraduate' },
  { key: 'area',                      label: 'Area' },
  { key: 'duration',                  label: 'Duration' },
  { key: 'course_level',              label: 'Course Level' },
  { key: 'credits',                   label: 'Credits' },
  { key: 'sessions',                  label: 'Sessions' },
  { key: 'min_sessions',              label: 'Min Sessions' },
  { key: 'honorarium_per_session',    label: 'Honorarium Per Session' },
  { key: 'actual_sessions_conducted', label: 'Number of Actual Sessions Conducted' },
  { key: 'partial_payment_sessions',  label: 'No of Actual Sessions Conducted for partial Payment' },
  { key: 'honorarium',                label: 'Honorarium' },
  { key: 'gst_applicable',            label: 'GST Applicable' },
  { key: 'gst_18',                    label: 'GST 18%' },
  { key: 'total_honorarium',          label: 'Total Honorarium' },
  { key: 'actual_convenience',        label: 'Actual Convenience' },
  { key: 'convenience',               label: 'Convenience' },
  { key: 'total_amount_to_be_paid',   label: 'Total Amount to be Paid' },
  { key: 'petrol_invoice_partial',    label: 'Petrol Invoice' },
  { key: 'tds_10',                    label: 'TDS 10%' },
  { key: 'amount_credited_to_bank',   label: 'Amount Credited to Bank' },
  { key: 'final_payment_sessions',    label: 'Number of sessions for Final Payment' },
  { key: 'honorarium_f',              label: 'Honorarium(F)' },
  { key: 'gst_18_f',                  label: 'GST 18%(F)' },
  { key: 'total_honorarium_f',        label: 'Total Honorarium(F)' },
  { key: 'convenience_f',             label: 'Convenience(F)' },
  { key: 'total_amount_f',            label: 'Total Amount to be Paid(F)' },
  { key: 'petrol_invoice',            label: 'Petrol Invoice ' },
  { key: 'tds_10_1',                  label: 'TDS 10% ' },
  { key: 'total_amount_credited',     label: 'Total Amount credited to Bank' },
  { key: 'as_per_account',            label: 'As per Account Department' },
  { key: 'faculty_coming_from',       label: 'Faculty Coming From' },
  { key: 'signing_authority',         label: 'Signing Authorities Name' },
  { key: 'designation',               label: 'Designation' },
  { key: 'school',                    label: 'School' },
  { key: 'program_manager',           label: 'Program Manager' },
  { key: 'type_of_payment',           label: 'Type of Payment' },
  { key: 'remarks',                   label: 'Remarks' },
  { key: 'email',                     label: 'Email' },
];

function FacultyPaymentView() {
  const [paymentData, setPaymentData] = useState({ data: [], total: 0, facultyName: '' });
  const [isLoading, setIsLoading] = useState(true);

  const toast = useToast();
  const displayMode = useBreakpointValue({ base: 'mobile', md: 'desktop' });
  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');
  const borderColor = useColorModeValue('gray.200', 'gray.600');
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';
  const titleColor = useColorModeValue('gray.700', 'white');
  const hoverBg = useColorModeValue('gray.50', 'gray.700');

  useEffect(() => {
    const fetchData = async () => {
      setIsLoading(true);
      try {
        const data = await visitingFacultyPaymentService.getPaymentsForSelf(1, 500, 'payment_date', 'desc');
        setPaymentData(data);
      } catch (error) {
        toast({ title: 'Error loading data', description: error.message, status: 'error', duration: 3000 });
      } finally {
        setIsLoading(false);
      }
    };
    fetchData();
  }, [toast]);

  // ── Shared table renderer ─────────────────────────────────────────────────
  const renderTable = (columns) => (
    <Box>
      {displayMode === 'desktop' ? (
        <Box overflowX="auto">
          {isLoading ? (
            <Table size="sm">
              <Thead>
                <Tr bg={gradientBg}>
                  {columns.map((_, i) => <Th key={i} color="white"><Skeleton height="18px" width="70%" /></Th>)}
                </Tr>
              </Thead>
              <Tbody>{[...Array(6)].map((_, i) => <SkeletonRow key={i} cols={columns.length} />)}</Tbody>
            </Table>
          ) : (
            <TableVirtuoso
              data={paymentData.data || []}
              style={{ height: 'calc(100vh - 300px)' }}
              components={{
                Table: ({ style, ...props }) => <Table {...props} size="sm" style={{ ...style }} />,
                TableHead: Thead,
                TableRow: ({ item: _record, ...props }) => <Tr {...props} _hover={{ bg: hoverBg }} />,
                TableBody: React.forwardRef(({ ...props }, ref) => <Tbody {...props} ref={ref} />),
                EmptyPlaceholder: () => (
                  <Tr>
                    <Td colSpan={columns.length} textAlign="center" py={10} color={textColor}>
                      No payment records found.
                    </Td>
                  </Tr>
                ),
              }}
              fixedHeaderContent={() => (
                <Tr bg={gradientBg}>
                  {columns.map(col => (
                    <Th key={col.key} color="white"
                      borderRight="1px solid rgba(255,255,255,0.2)"
                      borderBottom="1px solid rgba(255,255,255,0.3)"
                      whiteSpace="nowrap"
                      minW={col.key === 'course_title' || col.key === 'faculty_name' ? '180px' : '120px'}
                      fontSize="xs"
                    >
                      {col.label}
                    </Th>
                  ))}
                </Tr>
              )}
              itemContent={(_index, record) => (
                <>
                  {columns.map(col => (
                    <Td key={col.key} borderColor={borderColor}
                      borderRight="1px solid" borderRightColor={borderColor}
                      whiteSpace="nowrap"
                      maxW={col.key === 'course_title' || col.key === 'remarks' ? '220px' : undefined}
                      overflow="hidden" textOverflow="ellipsis"
                    >
                      {col.key === 'type_of_payment' && record[col.key] ? (
                        <Badge colorScheme={
                          record[col.key]?.toLowerCase().includes('final') ? 'green' :
                          record[col.key]?.toLowerCase().includes('partial') ? 'orange' : 'blue'
                        } fontSize="xs">
                          {record[col.key]}
                        </Badge>
                      ) : (
                        <Text fontSize="xs" color={textColor}>{record[col.key] || '—'}</Text>
                      )}
                    </Td>
                  ))}
                </>
              )}
            />
          )}
        </Box>
      ) : (
        <Stack spacing={3} px={4} py={2}>
          {isLoading ? (
            [...Array(4)].map((_, i) => (
              <Card key={i} p={4}><Stack align="start" spacing={2}>
                {[...Array(5)].map((__, j) => <Skeleton key={j} height="14px" width={`${60 + j * 5}%`} />)}
              </Stack></Card>
            ))
          ) : paymentData.data.length === 0 ? (
            <Text color={textColor} textAlign="center" py={6}>No payment records found.</Text>
          ) : (
            paymentData.data.map((record, idx) => (
              <Card key={record.id || idx} bg={bgColor} w="100%" p={4} variant="outline">
                <Stack direction="column" align="start" spacing={1}>
                  <HStack justify="space-between" w="100%" borderBottom="1px solid" borderColor={borderColor} pb={2}>
                    <Text fontWeight="bold" fontSize="sm" noOfLines={2}>{record.course_title || '—'}</Text>
                    {record.type_of_payment && (
                      <Badge colorScheme={record.type_of_payment?.toLowerCase().includes('final') ? 'green' : 'orange'} fontSize="xs">
                        {record.type_of_payment}
                      </Badge>
                    )}
                  </HStack>
                  {columns.filter(c => c.key !== 'course_title' && c.key !== 'type_of_payment').map(col => (
                    <Flex key={col.key} justify="space-between" w="100%" py={0.5}>
                      <Text fontSize="xs" color={textColor} fontWeight="medium" pr={2}>{col.label}:</Text>
                      <Text fontSize="xs" color={textColor} textAlign="right">{record[col.key] || '—'}</Text>
                    </Flex>
                  ))}
                </Stack>
              </Card>
            ))
          )}
        </Stack>
      )}
    </Box>
  );

  const activePillBg = useColorModeValue(
    'linear-gradient(135deg, #1E3C72 0%, #2563eb 100%, #2A5298 50%)',
    'linear-gradient(135deg, #6B46C1 0%, #D53F8C 100%)'
  );
  const barBg = useColorModeValue('rgba(255, 255, 255, 0.8)', 'rgba(26, 32, 44, 0.8)');
  const barBorder = useColorModeValue('gray.200', 'gray.700');
  const inactiveHoverBg = useColorModeValue('gray.50', 'whiteAlpha.100');
  const inactiveTextColor = useColorModeValue('gray.600', 'gray.400');
  const fadeColor = useColorModeValue('white', 'gray.800');

  // Summary info bar (academic year + reference number)
  const firstRecord = paymentData.data[0];
  const academicYear = firstRecord?.academic_year;
  const referenceNumber = firstRecord?.reference_number;

  return (
    <Box p={[2, 4, 6]} pt={[1, 2, 3]}>
      <style jsx>{`
        @keyframes shimmer {
          0% { transform: translateX(-150%); }
          100% { transform: translateX(150%); }
        }
      `}</style>

      <Tabs variant="unstyled" isLazy>
        {/* Fake ContextualNavBar for Tabs */}
        <Flex justify="center" mb={6}>
          <Box position="relative" maxW="100%">
            {/* Left Fade */}
            <Box position="absolute" left="0" top="0" bottom="0" w="40px" bgGradient={`to-r, ${fadeColor}, transparent`} zIndex={2} pointerEvents="none" borderRadius="full" />

            <Flex
              bg={barBg}
              boxShadow="xl"
              borderRadius="24px"
              px={4}
              py={1.5}
              align="center"
              justify="center"
              border="1px solid"
              borderColor={barBorder}
              backdropFilter="blur(16px)"
              overflow="hidden"
            >
              <TabList gap={2}>
                <Tab
                  py={2.5} px={5}
                  borderRadius="12px"
                  fontWeight="600"
                  fontSize="sm"
                  color={inactiveTextColor}
                  transition="all 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275)"
                  _selected={{
                    bgGradient: activePillBg,
                    color: 'white',
                    fontWeight: 'bold',
                    boxShadow: useColorModeValue('0 4px 12px rgba(37, 99, 235, 0.3)', '0 4px 12px rgba(213, 63, 140, 0.3)'),
                  }}
                  _hover={{ bg: inactiveHoverBg, transform: 'translateY(-2px)' }}
                  _active={{ transform: 'scale(1.02)' }}
                >
                  Course Details
                </Tab>
                <Tab
                  py={2.5} px={5}
                  borderRadius="12px"
                  fontWeight="600"
                  fontSize="sm"
                  color={inactiveTextColor}
                  transition="all 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275)"
                  _selected={{
                    bgGradient: activePillBg,
                    color: 'white',
                    fontWeight: 'bold',
                    boxShadow: useColorModeValue('0 4px 12px rgba(37, 99, 235, 0.3)', '0 4px 12px rgba(213, 63, 140, 0.3)'),
                  }}
                  _hover={{ bg: inactiveHoverBg, transform: 'translateY(-2px)' }}
                  _active={{ transform: 'scale(1.02)' }}
                >
                  Course Payment
                </Tab>
              </TabList>
            </Flex>

            {/* Right Fade */}
            <Box position="absolute" right="0" top="0" bottom="0" w="40px" bgGradient={`to-l, ${fadeColor}, transparent`} zIndex={2} pointerEvents="none" borderRadius="full" />
          </Box>
        </Flex>

        <TabPanels>
          {/* ── Course Details tab ── */}
          <TabPanel p={0}>
            <Card variant="outline" bg={bgColor} overflow="hidden">
              <Box px={6} py={4}>
                <Flex justify="space-between" align="center" mb={4} wrap="wrap" gap={3}>
                  <Box>
                    {isLoading ? (
                      <><Skeleton height="32px" width="220px" mb={2} /><Skeleton height="20px" width="180px" /></>
                    ) : (
                      <>
                        <Text fontSize="2xl" fontWeight="bold" color={titleColor}>My Payments</Text>
                        <Text color={textColor} fontSize="sm">
                          {paymentData.facultyName ? `Viewing records for ${paymentData.facultyName}` : 'Your payment history'}
                        </Text>
                      </>
                    )}
                  </Box>
                  {/* Academic year + reference number badges */}
                  {!isLoading && (academicYear || referenceNumber) && (
                    <HStack spacing={3} flexWrap="wrap">
                      {academicYear && (
                        <Box px={3} py={1} borderRadius="md" bg="blue.50" border="1px solid" borderColor="blue.200">
                          <Text fontSize="xs" color="blue.600" fontWeight="medium">Academic Year</Text>
                          <Text fontSize="sm" fontWeight="bold" color="blue.700">{academicYear}</Text>
                        </Box>
                      )}
                      {referenceNumber && (
                        <Box px={3} py={1} borderRadius="md" bg="purple.50" border="1px solid" borderColor="purple.200">
                          <Text fontSize="xs" color="purple.600" fontWeight="medium">Reference No.</Text>
                          <Text fontSize="sm" fontWeight="bold" color="purple.700">{referenceNumber}</Text>
                        </Box>
                      )}
                    </HStack>
                  )}
                </Flex>
                <Text color={textColor} fontSize="sm" mb={2}>
                  {isLoading ? <Skeleton height="20px" width="150px" /> : `Found ${paymentData.data.length} records`}
                </Text>
              </Box>
              {renderTable(COURSE_DETAIL_COLS)}
            </Card>
          </TabPanel>

          {/* ── Course Payment tab ── */}
          <TabPanel p={0}>
            <Card variant="outline" bg={bgColor} overflow="hidden">
              <Box px={6} py={4}>
                <Flex justify="space-between" align="center" mb={4} wrap="wrap" gap={3}>
                  <Box>
                    {isLoading ? (
                      <><Skeleton height="32px" width="220px" mb={2} /><Skeleton height="20px" width="180px" /></>
                    ) : (
                      <>
                        <Text fontSize="2xl" fontWeight="bold" color={titleColor}>My Payments</Text>
                        <Text color={textColor} fontSize="sm">
                          {paymentData.facultyName ? `Viewing records for ${paymentData.facultyName}` : 'Your payment history'}
                        </Text>
                      </>
                    )}
                  </Box>
                  {/* Academic year + reference number badges */}
                  {!isLoading && (academicYear || referenceNumber) && (
                    <HStack spacing={3} flexWrap="wrap">
                      {academicYear && (
                        <Box px={3} py={1} borderRadius="md" bg="blue.50" border="1px solid" borderColor="blue.200">
                          <Text fontSize="xs" color="blue.600" fontWeight="medium">Academic Year</Text>
                          <Text fontSize="sm" fontWeight="bold" color="blue.700">{academicYear}</Text>
                        </Box>
                      )}
                      {referenceNumber && (
                        <Box px={3} py={1} borderRadius="md" bg="purple.50" border="1px solid" borderColor="purple.200">
                          <Text fontSize="xs" color="purple.600" fontWeight="medium">Reference No.</Text>
                          <Text fontSize="sm" fontWeight="bold" color="purple.700">{referenceNumber}</Text>
                        </Box>
                      )}
                    </HStack>
                  )}
                </Flex>
                <Text color={textColor} fontSize="sm" mb={2}>
                  {isLoading ? <Skeleton height="20px" width="150px" /> : `Found ${paymentData.data.length} records`}
                </Text>
              </Box>
              {renderTable(COURSE_PAYMENT_COLS)}
            </Card>
          </TabPanel>
        </TabPanels>
      </Tabs>
    </Box>
  );
}

export default FacultyPaymentView;
