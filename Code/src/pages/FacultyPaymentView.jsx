// src/pages/FacultyPaymentView.jsx
import React, { useState, useEffect } from 'react';
import {
  Box, Table, Thead, Tbody, Tr, Th, Td,
  Flex, Text, Card, useToast, useColorModeValue,
  useBreakpointValue, Stack, Skeleton, HStack,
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

// ── Helper: derive Academic Year from semester string ─────────────────────────
// e.g. "Monsoon 2024" → "2024-25", "Winter 2024" → "2024-25", "Summer 2025" → "2024-25"
function deriveAcademicYear(semester) {
  if (!semester) return '';
  const match = semester.match(/\d{4}/);
  if (!match) return '';
  const yr = parseInt(match[0]);
  const lower = semester.toLowerCase();
  // Monsoon/Autumn = start of AY; Winter/Spring = end of AY
  if (lower.includes('monsoon') || lower.includes('autumn') || lower.includes('fall')) {
    return `${yr}-${String(yr + 1).slice(-2)}`;
  }
  // Winter/Spring/Summer belong to the AY that started the prior year
  return `${yr - 1}-${String(yr).slice(-2)}`;
}

// ── Helper: derive Reference No from sn ──────────────────────────────────────
function deriveRefNo(sn) {
  if (!sn && sn !== 0) return '';
  return `VFP-${String(sn).padStart(4, '0')}`;
}

// ── Column definitions ────────────────────────────────────────────────────────
// COURSE DETAILS tab columns
const COURSE_DETAIL_COLS = [
  { key: '_academic_year',        label: 'Academic Year' },
  { key: '_reference_no',         label: 'Reference No' },
  { key: 'faculty_name',          label: 'Faculty Name' },
  { key: 'name_as_per_bank',      label: 'Name as per Bank Record' },
  { key: 'semester',              label: 'Sem' },
  { key: 'course_code',           label: 'Course Code' },
  { key: 'section',               label: 'Section' },
  { key: 'course_offering_id',    label: 'Course Offering ID' },
  { key: 'course_title',          label: 'Course Title' },
  { key: 'ug_pg',                 label: 'Undergraduate/Postgraduate' },
  { key: 'area',                  label: 'Area' },
  { key: 'duration',              label: 'Duration' },
  { key: 'course_level',          label: 'Course Level' },
  { key: 'credits',               label: 'Credits' },
  { key: 'sessions',              label: 'Sessions Planned' },
  { key: 'min_sessions',          label: 'Min Sessions' },
  { key: 'faculty_coming_from',   label: 'Faculty Coming From' },
  { key: 'signing_authority',     label: "Signing Authorities Name" },
  { key: 'designation',           label: 'Designation' },
  { key: 'school',                label: 'School' },
  { key: 'program_manager',       label: 'Program Manager' },
];

// COURSE PAYMENTS tab columns
const COURSE_PAYMENT_COLS = [
  { key: '_academic_year',            label: 'Academic Year' },
  { key: '_reference_no',             label: 'Reference No' },
  { key: 'faculty_name',              label: 'Faculty Name' },
  { key: 'name_as_per_bank',          label: 'Name as per Bank Record' },
  { key: 'semester',                  label: 'Sem' },
  { key: 'course_code',               label: 'Course Code' },
  { key: 'section',                   label: 'Section' },
  { key: 'course_offering_id',        label: 'Course Offering ID' },
  { key: 'course_title',              label: 'Course Title' },
  { key: 'ug_pg',                     label: 'Undergraduate/Postgraduate' },
  { key: 'area',                      label: 'Area' },
  { key: 'duration',                  label: 'Duration' },
  { key: 'course_level',              label: 'Course Level' },
  { key: 'credits',                   label: 'Credits' },
  { key: 'sessions',                  label: 'Sessions Planned' },
  { key: 'min_sessions',              label: 'Min Sessions' },
  { key: 'honorarium_per_session',    label: 'Honorarium Per Session' },
  { key: 'honorarium',                label: 'Honorarium' },
  { key: 'convenience',               label: 'Convenience' },
  { key: 'gst_applicable',            label: 'GST Applicable' },
  { key: 'faculty_coming_from',       label: 'Faculty Coming From' },
  { key: 'signing_authority',         label: "Signing Authorities Name" },
  { key: 'designation',               label: 'Designation' },
  { key: 'school',                    label: 'School' },
  { key: 'program_manager',           label: 'Program Manager' },
];

// ── Enrich a record with derived fields ───────────────────────────────────────
function enrichRecord(record) {
  return {
    ...record,
    _academic_year: deriveAcademicYear(record.semester),
    _reference_no:  deriveRefNo(record.sn),
  };
}

// ── Reusable virtualized table ────────────────────────────────────────────────
function PaymentTable({ columns, data, isLoading, textColor, borderColor, hoverBg, gradientBg }) {
  return (
    <Box overflowX="auto">
      {isLoading ? (
        <Table size="sm">
          <Thead>
            <Tr bg={gradientBg}>
              {columns.map((_, i) => (
                <Th key={i} color="white"><Skeleton height="18px" width="70%" /></Th>
              ))}
            </Tr>
          </Thead>
          <Tbody>{[...Array(6)].map((_, i) => <SkeletonRow key={i} cols={columns.length} />)}</Tbody>
        </Table>
      ) : (
        <TableVirtuoso
          data={data}
          style={{ height: 'calc(100vh - 320px)' }}
          components={{
            Table: ({ style, ...props }) => <Table {...props} size="sm" style={{ ...style }} />,
            TableHead: Thead,
            TableRow: ({ item: _i, ...props }) => <Tr {...props} _hover={{ bg: hoverBg }} />, // eslint-disable-line no-unused-vars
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
                <Th
                  key={col.key}
                  color="white"
                  borderRight="1px solid rgba(255,255,255,0.2)"
                  borderBottom="1px solid rgba(255,255,255,0.3)"
                  whiteSpace="nowrap"
                >
                  {col.label}
                </Th>
              ))}
            </Tr>
          )}
          itemContent={(_index, record) => (
            <>
              {columns.map(col => (
                <Td
                  key={col.key}
                  borderColor={borderColor}
                  borderRight="1px solid"
                  borderRightColor={borderColor}
                  whiteSpace="nowrap"
                  maxW={col.key === 'course_title' ? '220px' : undefined}
                  overflow="hidden"
                  textOverflow="ellipsis"
                >
                  <Text fontSize="xs" color={textColor}>
                    {record[col.key] || ''}
                  </Text>
                </Td>
              ))}
            </>
          )}
        />
      )}
    </Box>
  );
}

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
  const tabBorderColor = useColorModeValue('gray.200', 'gray.600');

  useEffect(() => {
    const fetchData = async () => {
      setIsLoading(true);
      try {
        const data = await visitingFacultyPaymentService.getPaymentsForSelf(1, 500, 'payment_date', 'desc');
        // Enrich with derived fields
        setPaymentData({ ...data, data: (data.data || []).map(enrichRecord) });
      } catch (error) {
        toast({ title: 'Error loading data', description: error.message, status: 'error', duration: 3000 });
      } finally {
        setIsLoading(false);
      }
    };
    fetchData();
  }, [toast]);

  return (
    <Box p={[2, 4, 6]} pt={[1, 2, 3]}>
      <style>{`
        @keyframes shimmer {
          0% { transform: translateX(-150%); }
          100% { transform: translateX(150%); }
        }
      `}</style>

      <Card variant="outline" bg={bgColor} overflow="hidden">
        <Box px={6} py={4}>
          <Flex justify="space-between" align="center" mb={4}>
            <Box>
              {isLoading ? (
                <><Skeleton height="32px" width="220px" mb={2} /><Skeleton height="20px" width="180px" /></>
              ) : (
                <>
                  <Text fontSize="2xl" fontWeight="bold" color={titleColor}>
                    My Payments
                  </Text>
                  <Text color={textColor} fontSize="sm">
                    {paymentData.facultyName ? `Viewing records for ${paymentData.facultyName}` : 'Your payment history'}
                  </Text>
                </>
              )}
            </Box>
          </Flex>

          <Text color={textColor} fontSize="sm" mb={2}>
            {isLoading
              ? <Skeleton height="20px" width="150px" />
              : `Found ${paymentData.data.length} records`}
          </Text>
        </Box>

        {/* ── Tabs ── */}
        <Tabs
          colorScheme="blue"
          isLazy
          variant="line"
        >
          <Box
            borderBottom="1px solid"
            borderColor={tabBorderColor}
            px={6}
          >
            <TabList border="none">
              <Tab
                fontSize="sm"
                fontWeight="600"
                _selected={{
                  color: 'blue.600',
                  borderBottomColor: 'blue.500',
                  borderBottomWidth: '2px',
                }}
                pb={3}
                mr={2}
              >
                Course Details
              </Tab>
              <Tab
                fontSize="sm"
                fontWeight="600"
                _selected={{
                  color: 'blue.600',
                  borderBottomColor: 'blue.500',
                  borderBottomWidth: '2px',
                }}
                pb={3}
              >
                Course Payments
              </Tab>
            </TabList>
          </Box>

          <TabPanels>
            {/* ── Course Details tab ── */}
            <TabPanel p={0}>
              {displayMode === 'desktop' ? (
                <PaymentTable
                  columns={COURSE_DETAIL_COLS}
                  data={paymentData.data}
                  isLoading={isLoading}
                  textColor={textColor}
                  borderColor={borderColor}
                  hoverBg={hoverBg}
                  gradientBg={gradientBg}
                />
              ) : (
                <MobileCardList
                  columns={COURSE_DETAIL_COLS}
                  data={paymentData.data}
                  isLoading={isLoading}
                  bgColor={bgColor}
                  textColor={textColor}
                  borderColor={borderColor}
                />
              )}
            </TabPanel>

            {/* ── Course Payments tab ── */}
            <TabPanel p={0}>
              {displayMode === 'desktop' ? (
                <PaymentTable
                  columns={COURSE_PAYMENT_COLS}
                  data={paymentData.data}
                  isLoading={isLoading}
                  textColor={textColor}
                  borderColor={borderColor}
                  hoverBg={hoverBg}
                  gradientBg={gradientBg}
                />
              ) : (
                <MobileCardList
                  columns={COURSE_PAYMENT_COLS}
                  data={paymentData.data}
                  isLoading={isLoading}
                  bgColor={bgColor}
                  textColor={textColor}
                  borderColor={borderColor}
                />
              )}
            </TabPanel>
          </TabPanels>
        </Tabs>
      </Card>
    </Box>
  );
}

// ── Mobile card list ──────────────────────────────────────────────────────────
function MobileCardList({ columns, data, isLoading, bgColor, textColor, borderColor }) {
  if (isLoading) {
    return (
      <Stack spacing={3} px={4} py={2}>
        {[...Array(4)].map((_, i) => (
          <Card key={i} p={4}><Stack align="start" spacing={2}>
            {[...Array(5)].map((__, j) => <Skeleton key={j} height="14px" width={`${60 + j * 5}%`} />)}
          </Stack></Card>
        ))}
      </Stack>
    );
  }
  if (data.length === 0) {
    return (
      <Text color={textColor} textAlign="center" py={6} px={4}>
        No payment records found.
      </Text>
    );
  }
  return (
    <Stack spacing={3} px={4} py={2}>
      {data.map((record, idx) => (
        <Card key={record.sn || idx} bg={bgColor} w="100%" p={4} variant="outline">
          <Stack direction="column" align="start" spacing={2}>
            <HStack justify="space-between" w="100%" borderBottom="1px solid" borderColor={borderColor} pb={2}>
              <Text fontWeight="bold" fontSize="sm" noOfLines={2}>{record.course_title || '—'}</Text>
            </HStack>
            <Box w="100%">
              {columns.map(col => {
                if (col.key === 'course_title') return null;
                return (
                  <Flex key={col.key} justify="space-between" py={1} borderBottom="1px solid" borderColor="gray.100">
                    <Text fontSize="xs" color={textColor} fontWeight="medium" pr={2}>{col.label}:</Text>
                    <Text fontSize="xs" color={textColor} textAlign="right">{record[col.key] || '—'}</Text>
                  </Flex>
                );
              })}
            </Box>
          </Stack>
        </Card>
      ))}
    </Stack>
  );
}

export default FacultyPaymentView;
