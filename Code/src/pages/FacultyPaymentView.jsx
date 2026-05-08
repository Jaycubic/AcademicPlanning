// src/pages/FacultyPaymentView.jsx
import React, { useState, useEffect } from 'react';
import {
  Box, Table, Thead, Tbody, Tr, Th, Td,
  Flex, Text, Card, useToast, useColorModeValue,
  Spinner, useBreakpointValue, Stack, Badge, Skeleton, HStack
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
const COLUMNS = [
  { key: 'faculty_name',              label: 'Full Name' },
  { key: 'course_code',               label: 'course code' },
  { key: 'name_as_per_bank',          label: 'name as per bank' },
  { key: 'course_offering_id',        label: 'course offering id' },
  { key: 'course_title',              label: 'course title' },
  { key: 'credits',                   label: 'credits' },
  { key: 'sessions',                  label: '#planned sessions' },
  { key: 'actual_sessions_conducted', label: 'actual sessions conducted' },
  { key: 'honorarium_per_session',    label: 'honorarium per session' },
  { key: 'type_of_payment',           label: 'payment type' },
  { key: 'total_honorarium',          label: 'total honorarium' },
  { key: 'gst_applicable',            label: 'GST applicable' },
  { key: 'gst_18',                    label: 'GST 18%' },
  { key: 'honorarium',                label: 'honorarium' },
  { key: 'partial_payment_sessions',  label: '#of actual sessions for partial payments' },
  { key: 'final_payment_sessions',    label: 'number of sessions for final payment' },
  { key: 'honorarium_f',              label: 'honorium (F)' },
  { key: 'gst_18_f',                  label: 'GST(F)' },
  { key: 'convenience_f',             label: 'convenience (F)' },
  { key: 'total_amount_to_be_paid',   label: 'Total amount paid partial' },
  { key: 'total_amount_f',            label: 'Total amount paid final' },
  { key: 'tds_10',                    label: 'TDS10% in partial' },
  { key: 'amount_credited_to_bank',   label: 'amount credited' },
  { key: 'tds_10_1',                  label: 'TDS10%' },
  { key: 'total_amount_credited',     label: 'amount credited ' },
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

  return (
    <Box p={[2, 4, 6]} pt={[1, 2, 3]}>
      <style jsx>{`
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

          <Text color={textColor} fontSize="sm" mb={4}>
            {isLoading
              ? <Skeleton height="20px" width="150px" />
              : `Found ${paymentData.data.length} records`}
          </Text>
        </Box>

        <Box>
          {displayMode === 'desktop' ? (
            <Box overflowX="auto">
              {isLoading ? (
                <Table size="sm">
                  <Thead>
                    <Tr bg={gradientBg}>
                      {COLUMNS.map((_, i) => (
                        <Th key={i} color="white"><Skeleton height="18px" width="70%" /></Th>
                      ))}
                    </Tr>
                  </Thead>
                  <Tbody>{[...Array(6)].map((_, i) => <SkeletonRow key={i} cols={COLUMNS.length} />)}</Tbody>
                </Table>
              ) : (
                <TableVirtuoso
                  data={paymentData.data || []}
                  style={{ height: 'calc(100vh - 250px)' }}
                  components={{
                    Table: ({ style, ...props }) => <Table {...props} size="sm" style={{ ...style }} />,
                    TableHead: Thead,
                    TableRow: ({ item: _record, ...props }) => <Tr {...props} _hover={{ bg: hoverBg }} />,
                    TableBody: React.forwardRef(({ ...props }, ref) => <Tbody {...props} ref={ref} />),
                    EmptyPlaceholder: () => (
                      <Tr>
                        <Td colSpan={COLUMNS.length} textAlign="center" py={10} color={textColor}>
                          No payment records found.
                        </Td>
                      </Tr>
                    ),
                  }}
                  fixedHeaderContent={() => (
                    <Tr bg={gradientBg}>
                      {COLUMNS.map(col => (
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
                      {COLUMNS.map(col => (
                        <Td
                          key={col.key}
                          borderColor={borderColor}
                          borderRight="1px solid"
                          borderRightColor={borderColor}
                          whiteSpace="nowrap"
                          maxW={col.key === 'remarks' || col.key === 'course_title' ? '220px' : undefined}
                          overflow="hidden"
                          textOverflow="ellipsis"
                        >
                          {col.key === 'type_of_payment' && record[col.key] ? (
                            <Badge
                              colorScheme={
                                record[col.key]?.toLowerCase().includes('final') ? 'green' :
                                record[col.key]?.toLowerCase().includes('partial') ? 'orange' : 'blue'
                              }
                              fontSize="xs"
                            >
                              {record[col.key]}
                            </Badge>
                          ) : (
                            <Text fontSize="xs" color={textColor}>
                              {record[col.key] || '—'}
                            </Text>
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
                <Text color={textColor} textAlign="center" py={6}>
                  No payment records found.
                </Text>
              ) : (
                paymentData.data.map((record, idx) => (
                  <Card key={record.id || idx} bg={bgColor} w="100%" p={4} variant="outline">
                    <Stack direction="column" align="start" spacing={2}>
                      <HStack justify="space-between" w="100%" borderBottom="1px solid" borderColor={borderColor} pb={2}>
                        <Text fontWeight="bold" fontSize="sm" noOfLines={2}>{record.course_title || '—'}</Text>
                        {record.type_of_payment && (
                          <Badge colorScheme={record.type_of_payment?.toLowerCase().includes('final') ? 'green' : 'orange'} fontSize="xs">
                            {record.type_of_payment}
                          </Badge>
                        )}
                      </HStack>
                      <Box w="100%">
                        {COLUMNS.map(col => {
                          if (col.key === 'course_title' || col.key === 'type_of_payment') return null; // Already at top
                          return (
                            <Flex key={col.key} justify="space-between" py={1} borderBottom="1px solid" borderColor={useColorModeValue('gray.100', 'gray.700')}>
                              <Text fontSize="xs" color={textColor} fontWeight="medium" pr={2}>{col.label}:</Text>
                              <Text fontSize="xs" color={textColor} textAlign="right">{record[col.key] || '—'}</Text>
                            </Flex>
                          )
                        })}
                      </Box>
                    </Stack>
                  </Card>
                ))
              )}
            </Stack>
          )}
        </Box>
      </Card>
    </Box>
  );
}

export default FacultyPaymentView;
