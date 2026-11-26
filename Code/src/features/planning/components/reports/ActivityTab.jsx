// src/components/planning/reports/ActivityTab.jsx
import { useState, useEffect } from 'react';
import {
  Box,
  Flex,
  Text,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  Badge,
  Button,
  HStack,
  Spinner,
  Center,
  Collapse,
  Code,
  SimpleGrid,
} from '@chakra-ui/react';
import { format } from 'date-fns';
import { reportService } from '../../../../services/planning/reportService';

const ACTION_COLORS = {
  CREATE: 'green',
  UPDATE: 'blue',
  DELETE: 'red',
  TRANSITION: 'purple',
  ASSIGN: 'cyan',
  IMPORT: 'orange',
};

export function ActivityTab({ cycleId }) {
  const [logs, setLogs] = useState([]);
  const [meta, setMeta] = useState(null);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [isLoading, setIsLoading] = useState(false);

  // Expanded row details cache
  const [expandedId, setExpandedId] = useState(null);
  const [detailsCache, setDetailsCache] = useState({});
  const [isDetailLoading, setIsDetailLoading] = useState(false);

  useEffect(() => {
    if (!cycleId) return;

    let mounted = true;
    async function fetchAudit() {
      setIsLoading(true);
      try {
        const res = await reportService.audit(cycleId, { page, limit: 25 });
        if (!mounted) return;
        const rows = res?.data || [];
        setLogs(rows);
        setMeta(res?.meta || null);
        setTotalCount(res?.meta?.total || rows.length);
        setTotalPages(res?.meta?.total_pages || Math.ceil((res?.meta?.total || rows.length) / 25) || 1);
      } catch (err) {
        console.error('[ActivityTab] Failed to fetch audit logs:', err);
      } finally {
        if (mounted) setIsLoading(false);
      }
    }

    fetchAudit();
    return () => { mounted = false; };
  }, [cycleId, page]);

  async function handleToggleExpand(id) {
    if (expandedId === id) {
      setExpandedId(null);
      return;
    }

    setExpandedId(id);
    if (!detailsCache[id]) {
      setIsDetailLoading(true);
      try {
        const res = await reportService.auditDetail(cycleId, id);
        const detail = res?.data || res;
        setDetailsCache((prev) => ({ ...prev, [id]: detail }));
      } catch (err) {
        console.error('[ActivityTab] Failed to fetch audit detail:', err);
      } finally {
        setIsDetailLoading(false);
      }
    }
  }

  function formatTime(isoString) {
    try {
      return format(new Date(isoString), 'MMM d, yyyy HH:mm:ss');
    } catch {
      return isoString || '—';
    }
  }

  return (
    <Box
      bg="white"
      p={5}
      borderRadius="16px"
      border="1px solid #E2E8F0"
      boxShadow="sm"
    >
      <Flex justify="space-between" align="center" mb={4}>
        <Box>
          <Text fontSize="md" fontWeight="700" color="#1E293B">
            Planning Cycle Audit History ({totalCount} events)
          </Text>
          <Text fontSize="xs" color="#64748B">
            Click on any row to expand before and after mutation state
          </Text>
        </Box>
      </Flex>

      {isLoading ? (
        <Center h="250px">
          <Spinner size="lg" color="blue.500" thickness="3px" />
        </Center>
      ) : (
        <>
          <Box overflowX="auto">
            <Table size="sm" variant="simple">
              <Thead bg="#F8FAFC">
                <Tr>
                  <Th>Timestamp</Th>
                  <Th>User</Th>
                  <Th>Entity</Th>
                  <Th>Entity ID</Th>
                  <Th>Action</Th>
                  <Th>Changed Fields / Summary</Th>
                </Tr>
              </Thead>
              <Tbody>
                {logs.map((log) => {
                  const isExpanded = expandedId === log.id;
                  const detail = detailsCache[log.id];

                  return (
                    <Tr
                      key={log.id}
                      cursor="pointer"
                      onClick={() => handleToggleExpand(log.id)}
                      _hover={{ bg: '#F8FAFC' }}
                    >
                      <Td color="#64748B" whiteSpace="nowrap">
                        {formatTime(log.created_at)}
                      </Td>
                      <Td fontWeight="600" color="#1E293B">{log.username || 'System'}</Td>
                      <Td fontWeight="500" color="#334155">{log.entity}</Td>
                      <Td color="#64748B">{log.entity_id || '—'}</Td>
                      <Td>
                        <Badge
                          size="sm"
                          colorScheme={ACTION_COLORS[log.action] || 'gray'}
                          variant="subtle"
                        >
                          {log.action}
                        </Badge>
                      </Td>
                      <Td color="#334155">
                        <Text fontSize="xs" maxW="300px" isTruncated>
                          {log.summary || '—'}
                        </Text>
                        {/* Expanded Diff View */}
                        <Collapse in={isExpanded} animateOpacity>
                          <Box
                            mt={3}
                            p={3}
                            bg="#F8FAFC"
                            borderRadius="8px"
                            border="1px solid #E2E8F0"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {isDetailLoading && !detail ? (
                              <Center p={3}>
                                <Spinner size="sm" />
                              </Center>
                            ) : (
                              <SimpleGrid columns={{ base: 1, md: 2 }} spacing={3}>
                                <Box>
                                  <Text fontSize="11px" fontWeight="700" color="#64748B" mb={1}>
                                    BEFORE:
                                  </Text>
                                  <Code
                                    display="block"
                                    whiteSpace="pre-wrap"
                                    p={2}
                                    borderRadius="4px"
                                    fontSize="10px"
                                  >
                                    {detail?.before ? JSON.stringify(detail.before, null, 2) : 'None'}
                                  </Code>
                                </Box>
                                <Box>
                                  <Text fontSize="11px" fontWeight="700" color="#64748B" mb={1}>
                                    AFTER:
                                  </Text>
                                  <Code
                                    display="block"
                                    whiteSpace="pre-wrap"
                                    p={2}
                                    borderRadius="4px"
                                    fontSize="10px"
                                  >
                                    {detail?.after ? JSON.stringify(detail.after, null, 2) : 'None'}
                                  </Code>
                                </Box>
                              </SimpleGrid>
                            )}
                          </Box>
                        </Collapse>
                      </Td>
                    </Tr>
                  );
                })}
                {logs.length === 0 && (
                  <Tr>
                    <Td colSpan={6} textAlign="center" py={8} color="#94A3B8">
                      No audit log records for this planning cycle.
                    </Td>
                  </Tr>
                )}
              </Tbody>
            </Table>
          </Box>

          {/* Pagination */}
          <Flex justify="space-between" align="center" mt={4} pt={2} borderTop="1px solid #F1F5F9">
            <Text fontSize="xs" color="#64748B">
              Page {page} of {totalPages}
            </Text>
            <HStack spacing={2}>
              <Button
                size="xs"
                isDisabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <Button
                size="xs"
                isDisabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </HStack>
          </Flex>
        </>
      )}
    </Box>
  );
}
