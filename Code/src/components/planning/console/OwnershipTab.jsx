// Code/src/components/planning/console/OwnershipTab.jsx
import React, { useState, useEffect, useCallback } from 'react';
import {
  Box,
  Heading,
  Text,
  SimpleGrid,
  Stat,
  StatLabel,
  StatNumber,
  Badge,
  Input,
  InputGroup,
  InputLeftElement,
  Button,
  ButtonGroup,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  Tooltip,
  IconButton,
  Collapse,
  Flex,
  Alert,
  AlertIcon,
  Spinner,
  useToast,
  Icon,
} from '@chakra-ui/react';
import {
  MagnifyingGlassIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  ArrowPathIcon,
  CheckCircleIcon,
  ExclamationCircleIcon,
} from '@heroicons/react/24/outline';
import { useSearchParams } from 'react-router-dom';

import { ownershipService } from '../../../services/planning/ownershipService';
import { OwnershipCandidates } from './OwnershipCandidates';
import { MapNameDialog } from './MapNameDialog';
import { describeError } from '../../../utils/planning/describeError';

export function OwnershipTab({ cycle }) {
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  // Filter state
  const initialStatus = searchParams.get('status') ||
    (searchParams.get('unresolved') === 'true' ? 'unresolved' : 'attention');
  const [status, setStatus] = useState(initialStatus);
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const limit = 50;

  // Data state
  const [summary, setSummary] = useState(null);
  const [loadingSummary, setLoadingSummary] = useState(false);

  const [items, setItems] = useState([]);
  const [meta, setMeta] = useState({ total: 0, page: 1, limit: 50, totalPages: 1 });
  const [loadingList, setLoadingList] = useState(false);

  // Expansion & mutation state
  const [expandedCodes, setExpandedCodes] = useState(new Set());
  const [isApplying, setIsApplying] = useState(false);
  const [isMutating, setIsMutating] = useState(false);

  // Map name dialog
  const [mapDialogState, setMapDialogState] = useState({ isOpen: false, unmapped: null });

  const fetchSummary = useCallback(async () => {
    if (!cycle?.id) return;
    setLoadingSummary(true);
    try {
      const res = await ownershipService.getSummary(cycle.id);
      const data = res?.data ?? res;
      setSummary(data);
    } catch (err) {
      console.error('Failed to load ownership summary:', err);
    } finally {
      setLoadingSummary(false);
    }
  }, [cycle?.id]);

  const fetchList = useCallback(async () => {
    if (!cycle?.id) return;
    setLoadingList(true);
    try {
      const res = await ownershipService.list(cycle.id, {
        status,
        q: searchQuery,
        page,
        limit,
      });
      const data = res?.data ?? res;
      setItems(Array.isArray(data) ? data : (data?.data || []));
      setMeta(res?.meta || { total: data?.length || 0, page, limit, totalPages: 1 });
    } catch (err) {
      console.error('Failed to load ownership list:', err);
    } finally {
      setLoadingList(false);
    }
  }, [cycle?.id, status, searchQuery, page, limit]);

  useEffect(() => {
    fetchSummary();
  }, [fetchSummary]);

  useEffect(() => {
    fetchList();
  }, [fetchList]);

  function handleFilterChange(newStatus) {
    setStatus(newStatus);
    setPage(1);
    setSearchParams((prev) => {
      prev.set('status', newStatus);
      return prev;
    });
  }

  function toggleExpand(code) {
    setExpandedCodes((prev) => {
      const next = new Set(prev);
      if (next.has(code)) {
        next.delete(code);
      } else {
        next.add(code);
      }
      return next;
    });
  }

  async function handleSelectCandidate(courseCode, candidate) {
    setIsMutating(true);
    try {
      await ownershipService.putOverride(courseCode, {
        department_id: candidate.department_id,
        area_id: candidate.area_id,
        area: candidate.area,
      });
      toast({
        status: 'success',
        title: 'Override Saved',
        description: `Set owner for ${courseCode} to ${candidate.department}.`,
        duration: 3000,
      });
      fetchSummary();
      fetchList();
    } catch (err) {
      const { title, description } = describeError(err);
      toast({ status: 'error', title, description, duration: 5000, isClosable: true });
    } finally {
      setIsMutating(false);
    }
  }

  async function handleRemoveOverride(courseCode) {
    setIsMutating(true);
    try {
      await ownershipService.deleteOverride(courseCode);
      toast({
        status: 'info',
        title: 'Override Removed',
        description: `${courseCode} returned to Annexure derivation.`,
        duration: 3000,
      });
      fetchSummary();
      fetchList();
    } catch (err) {
      const { title, description } = describeError(err);
      toast({ status: 'error', title, description, duration: 5000, isClosable: true });
    } finally {
      setIsMutating(false);
    }
  }

  async function handleApplyToPlan() {
    if (!cycle?.id) return;
    setIsApplying(true);
    try {
      const res = await ownershipService.apply(cycle.id);
      const updated = res?.updated_count ?? 0;
      const skipped = res?.skipped_count ?? 0;
      toast({
        status: 'success',
        title: 'Applied to Plan',
        description: `Updated ${updated} offerings with current ownership (${skipped} skipped or locked).`,
        duration: 4000,
      });
      fetchSummary();
      fetchList();
    } catch (err) {
      const { title, description } = describeError(err);
      toast({ status: 'error', title, description, duration: 6000, isClosable: true });
    } finally {
      setIsApplying(false);
    }
  }

  // Summary counts
  const resolvedAuto = summary?.by_method
    ? (summary.by_method.ANNEXURE_UNIQUE || 0) +
      (summary.by_method.ANNEXURE_PREFIX || 0) +
      (summary.by_method.ANNEXURE_MAJORITY || 0)
    : 0;
  const needsDecision = summary?.ambiguous || 0;
  const cannotResolve = summary?.unresolved || 0;
  const overrides = summary?.overrides || 0;
  const isAllGreen = cannotResolve === 0 && needsDecision === 0;

  return (
    <Box>
      {/* Intro text */}
      <Box mb={4}>
        <Text fontSize="sm" color="gray.600">
          Department, School and Area are taken from the Annexure automatically. You only need to review the courses below if the system is unsure.
        </Text>
      </Box>

      {/* Tiles */}
      <SimpleGrid columns={{ base: 2, md: 4 }} spacing={4} mb={6}>
        <Box p={4} bg="white" border="1px solid" borderColor="gray.200" borderRadius="10px">
          <Stat>
            <StatLabel fontSize="xs" color="gray.500" fontWeight="bold">
              Resolved automatically
            </StatLabel>
            <StatNumber fontSize="2xl" color="green.600">
              {loadingSummary ? <Spinner size="sm" /> : resolvedAuto}
            </StatNumber>
          </Stat>
        </Box>

        <Box p={4} bg="white" border="1px solid" borderColor="gray.200" borderRadius="10px">
          <Stat>
            <StatLabel fontSize="xs" color="orange.600" fontWeight="bold">
              Needs a decision
            </StatLabel>
            <StatNumber fontSize="2xl" color="orange.500">
              {loadingSummary ? <Spinner size="sm" /> : needsDecision}
            </StatNumber>
          </Stat>
        </Box>

        <Box p={4} bg="white" border="1px solid" borderColor="gray.200" borderRadius="10px">
          <Stat>
            <StatLabel fontSize="xs" color="red.600" fontWeight="bold">
              Cannot resolve
            </StatLabel>
            <StatNumber fontSize="2xl" color="red.500">
              {loadingSummary ? <Spinner size="sm" /> : cannotResolve}
            </StatNumber>
          </Stat>
        </Box>

        <Box p={4} bg="white" border="1px solid" borderColor="gray.200" borderRadius="10px">
          <Stat>
            <StatLabel fontSize="xs" color="blue.600" fontWeight="bold">
              Manual overrides
            </StatLabel>
            <StatNumber fontSize="2xl" color="blue.600">
              {loadingSummary ? <Spinner size="sm" /> : overrides}
            </StatNumber>
          </Stat>
        </Box>
      </SimpleGrid>

      {/* All Green Alert */}
      {isAllGreen && !loadingSummary && (
        <Alert status="success" borderRadius="8px" mb={4} variant="subtle">
          <AlertIcon as={CheckCircleIcon} />
          <Text fontSize="sm" fontWeight="semibold">
            Nothing to review ✔ All courses resolve automatically to master departments and schools.
          </Text>
        </Alert>
      )}

      {/* Controls: Filter chips, search, Apply button */}
      <Flex justify="space-between" align="center" wrap="wrap" gap={3} mb={4}>
        <ButtonGroup size="sm" isAttached variant="outline">
          <Button
            colorScheme={status === 'attention' ? 'blue' : 'gray'}
            variant={status === 'attention' ? 'solid' : 'outline'}
            onClick={() => handleFilterChange('attention')}
          >
            Needs attention {needsDecision + cannotResolve > 0 && `(${needsDecision + cannotResolve})`}
          </Button>
          <Button
            colorScheme={status === 'unresolved' ? 'red' : 'gray'}
            variant={status === 'unresolved' ? 'solid' : 'outline'}
            onClick={() => handleFilterChange('unresolved')}
          >
            Cannot resolve {cannotResolve > 0 && `(${cannotResolve})`}
          </Button>
          <Button
            colorScheme={status === 'ambiguous' ? 'orange' : 'gray'}
            variant={status === 'ambiguous' ? 'solid' : 'outline'}
            onClick={() => handleFilterChange('ambiguous')}
          >
            Unsure {needsDecision > 0 && `(${needsDecision})`}
          </Button>
          <Button
            colorScheme={status === 'overridden' ? 'purple' : 'gray'}
            variant={status === 'overridden' ? 'solid' : 'outline'}
            onClick={() => handleFilterChange('overridden')}
          >
            Overridden {overrides > 0 && `(${overrides})`}
          </Button>
          <Button
            colorScheme={status === 'all' ? 'blue' : 'gray'}
            variant={status === 'all' ? 'solid' : 'outline'}
            onClick={() => handleFilterChange('all')}
          >
            All
          </Button>
        </ButtonGroup>

        <Flex gap={2} align="center" flex="1" maxW="400px">
          <InputGroup size="sm">
            <InputLeftElement pointerEvents="none">
              <Icon as={MagnifyingGlassIcon} color="gray.400" />
            </InputLeftElement>
            <Input
              placeholder="Search code, dept, school..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              borderRadius="6px"
            />
          </InputGroup>

          <Button
            size="sm"
            colorScheme="blue"
            leftIcon={<Icon as={ArrowPathIcon} boxSize={4} />}
            onClick={handleApplyToPlan}
            isLoading={isApplying}
            whiteSpace="nowrap"
          >
            Apply to this plan
          </Button>
        </Flex>
      </Flex>

      {/* Table */}
      <Box bg="white" border="1px solid" borderColor="gray.200" borderRadius="8px" overflow="hidden">
        {loadingList ? (
          <Flex justify="center" align="center" p={12}>
            <Spinner size="lg" color="blue.500" />
          </Flex>
        ) : items.length === 0 ? (
          <Box p={8} textAlign="center">
            <Text fontSize="sm" color="gray.500">
              No courses matching the selected filter.
            </Text>
          </Box>
        ) : (
          <Table size="sm" variant="simple">
            <Thead bg="gray.50">
              <Tr>
                <Th width="40px" />
                <Th>Course Code</Th>
                <Th>Chosen Owner</Th>
                <Th>School</Th>
                <Th>Area</Th>
                <Th textAlign="center">Offerings</Th>
                <Th textAlign="right">Action</Th>
              </Tr>
            </Thead>
            <Tbody>
              {items.map((row) => {
                const isExpanded = expandedCodes.has(row.course_code);
                const isOverridden = row.method === 'MANUAL' || Boolean(row.override);

                let confColor = 'green';
                if (row.confidence === 'MEDIUM') confColor = 'purple';
                if (row.confidence === 'LOW') confColor = 'orange';

                return (
                  <React.Fragment key={row.course_code}>
                    <Tr
                      _hover={{ bg: 'gray.50' }}
                      cursor="pointer"
                      onClick={() => toggleExpand(row.course_code)}
                      bg={row.unresolved ? 'red.50' : (row.ambiguous ? 'orange.50' : 'white')}
                    >
                      <Td p={2} textAlign="center" onClick={(e) => e.stopPropagation()}>
                        <IconButton
                          size="xs"
                          variant="ghost"
                          icon={<Icon as={isExpanded ? ChevronUpIcon : ChevronDownIcon} boxSize={4} />}
                          onClick={() => toggleExpand(row.course_code)}
                          aria-label="Expand row"
                        />
                      </Td>
                      <Td fontWeight="bold" color="gray.800">
                        {row.course_code}
                      </Td>
                      <Td>
                        {row.unresolved ? (
                          <Flex align="center" gap={1}>
                            <Badge colorScheme="red" fontSize="2xs">
                              Unresolved
                            </Badge>
                            <Text fontSize="xs" color="red.600">
                              {row.reason === 'NO_ANNEXURE_ROWS'
                                ? 'No Annexure rows'
                                : (row.reason === 'DEPARTMENT_HAS_NO_SCHOOL'
                                  ? 'Department has no school'
                                  : 'Unknown department text in Annexure')}
                            </Text>
                          </Flex>
                        ) : (
                          <Flex align="center" gap={2}>
                            <Text fontSize="sm" fontWeight="medium">
                              {row.department || '—'}
                            </Text>
                            {isOverridden ? (
                              <Badge colorScheme="blue" fontSize="2xs">
                                MANUAL OVERRIDE
                              </Badge>
                            ) : (
                              <Tooltip label={`Method: ${row.method || 'ANNEXURE'}`}>
                                <Badge colorScheme={confColor} fontSize="2xs">
                                  {row.confidence || 'HIGH'}
                                </Badge>
                              </Tooltip>
                            )}
                          </Flex>
                        )}
                      </Td>
                      <Td fontSize="xs" color="gray.600">
                        {row.school || '—'}
                      </Td>
                      <Td fontSize="xs" color="gray.600">
                        {row.area || '—'}
                      </Td>
                      <Td textAlign="center" fontSize="xs" color="gray.600">
                        {row.offerings}
                      </Td>
                      <Td textAlign="right" onClick={(e) => e.stopPropagation()}>
                        {row.unresolved ? (
                          <Button
                            size="xs"
                            colorScheme="teal"
                            variant="outline"
                            onClick={() => {
                              const firstCand = row.candidates?.[0];
                              setMapDialogState({
                                isOpen: true,
                                unmapped: {
                                  kind: 'DEPARTMENT',
                                  text: firstCand?.department_text || row.course_code,
                                },
                              });
                            }}
                          >
                            Map name…
                          </Button>
                        ) : isOverridden ? (
                          <Button
                            size="xs"
                            colorScheme="red"
                            variant="ghost"
                            onClick={() => handleRemoveOverride(row.course_code)}
                            isLoading={isMutating}
                          >
                            Remove
                          </Button>
                        ) : (
                          <Button
                            size="xs"
                            variant="ghost"
                            colorScheme="blue"
                            onClick={() => toggleExpand(row.course_code)}
                          >
                            {isExpanded ? 'Hide' : 'Review'}
                          </Button>
                        )}
                      </Td>
                    </Tr>

                    <Tr>
                      <Td colSpan={7} p={0} borderBottom={isExpanded ? '1px solid #E2E8F0' : 'none'}>
                        <Collapse in={isExpanded} animateOpacity>
                          <OwnershipCandidates
                            row={row}
                            onSelectCandidate={handleSelectCandidate}
                            onRemoveOverride={handleRemoveOverride}
                            onMapName={(unmapped) =>
                              setMapDialogState({ isOpen: true, unmapped })
                            }
                            isMutating={isMutating}
                          />
                        </Collapse>
                      </Td>
                    </Tr>
                  </React.Fragment>
                );
              })}
            </Tbody>
          </Table>
        )}
      </Box>

      {/* Pagination */}
      {meta.totalPages > 1 && (
        <Flex justify="flex-end" align="center" gap={2} mt={3}>
          <Text fontSize="xs" color="gray.500">
            Page {meta.page} of {meta.totalPages} ({meta.total} courses)
          </Text>
          <Button
            size="xs"
            isDisabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            Prev
          </Button>
          <Button
            size="xs"
            isDisabled={page >= meta.totalPages}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </Button>
        </Flex>
      )}

      {/* Map Name Dialog */}
      <MapNameDialog
        isOpen={mapDialogState.isOpen}
        onClose={() => setMapDialogState({ isOpen: false, unmapped: null })}
        unmapped={mapDialogState.unmapped}
        onMapped={() => {
          fetchSummary();
          fetchList();
        }}
      />
    </Box>
  );
}
