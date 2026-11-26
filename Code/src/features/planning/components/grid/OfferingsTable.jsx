// src/components/planning/grid/OfferingsTable.jsx
import { useState, useCallback } from 'react'
import {
  Box, Table, Thead, Tbody, Tr, Th, Td, Flex, Text, Badge, Icon,
  IconButton, Tooltip, Collapse, Spinner, Menu, MenuButton, MenuList,
  MenuItem, MenuDivider, useToast,
} from '@chakra-ui/react'
import {
  ChevronRightIcon, ChevronDownIcon, EllipsisVerticalIcon,
  ExclamationTriangleIcon, ArrowPathIcon, NoSymbolIcon,
  ArrowsRightLeftIcon, PlusCircleIcon, ArrowsPointingOutIcon,
  PencilSquareIcon,
} from '@heroicons/react/24/outline'
import { SourceBadge } from '../../../../components/planning/SourceBadge'
import { gridService } from '../../../../services/planning/gridService'
import { describeError } from '../../../../utils/planning/describeError'

export function OfferingsTable({
  offerings = [],
  isLoading,
  canStructEdit = true,
  onEditOffering,
  onResplitOffering,
  onAddSection,
  onRefresh,
}) {
  const toast = useToast()
  const [expandedRows, setExpandedRows] = useState(new Set())
  const [offeringDetails, setOfferingDetails] = useState({})
  const [loadingDetails, setLoadingDetails] = useState(new Set())

  const toggleExpand = useCallback(async (offeringId) => {
    setExpandedRows((prev) => {
      const next = new Set(prev)
      if (next.has(offeringId)) {
        next.delete(offeringId)
      } else {
        next.add(offeringId)
        // Fetch details if not cached
        if (!offeringDetails[offeringId]) {
          setLoadingDetails((ld) => new Set(ld).add(offeringId))
          gridService.getOffering(offeringId)
            .then((res) => {
              setOfferingDetails((d) => ({ ...d, [offeringId]: res?.data ?? res }))
            })
            .catch((err) => console.error('Failed to get offering details', err))
            .finally(() => {
              setLoadingDetails((ld) => {
                const nextLd = new Set(ld)
                nextLd.delete(offeringId)
                return nextLd
              })
            })
        }
      }
      return next
    })
  }, [offeringDetails])

  async function handleToggleStatus(offering) {
    if (!offering?.id) return
    const isCancelled = offering.status === 'CANCELLED'
    try {
      await gridService.patchOffering(offering.id, {
        status: isCancelled ? 'ACTIVE' : 'CANCELLED',
      })
      toast({
        status: 'success',
        title: isCancelled ? 'Offering reactivated' : 'Offering cancelled',
        duration: 2500,
      })
      onRefresh?.()
    } catch (err) {
      const { title, description } = describeError(err)
      toast({ status: 'error', title, description, duration: 4000, isClosable: true })
    }
  }

  async function handleReletter(offering) {
    if (!offering?.id) return
    try {
      const res = await gridService.reletter(offering.id, { preview: false })
      toast({ status: 'success', title: 'Sections re-lettered successfully', duration: 2500 })
      onRefresh?.()
    } catch (err) {
      const { title, description } = describeError(err)
      toast({ status: 'error', title, description, duration: 4000, isClosable: true })
    }
  }

  if (isLoading) {
    return (
      <Box p={8} textAlign="center" bg="white" border="1px solid #E2E8F0" borderRadius="16px">
        <Spinner size="md" color="blue.500" />
      </Box>
    )
  }

  if (offerings.length === 0) {
    return (
      <Box p={8} textAlign="center" bg="white" border="1px solid #E2E8F0" borderRadius="16px" color="gray.400" fontSize="sm">
        No course offerings found.
      </Box>
    )
  }

  return (
    <Box border="1px solid #E2E8F0" borderRadius="16px" overflow="hidden" bg="white">
      <Table size="sm" variant="simple">
        <Thead bg="gray.50">
          <Tr>
            <Th width="32px"></Th>
            <Th fontSize="10px">Batch</Th>
            <Th fontSize="10px" isNumeric>Sem</Th>
            <Th fontSize="10px">Course</Th>
            <Th fontSize="10px" isNumeric>Credits</Th>
            <Th fontSize="10px">Department</Th>
            <Th fontSize="10px" isNumeric>Demand</Th>
            <Th fontSize="10px" isNumeric>Sections</Th>
            <Th fontSize="10px" isNumeric>Capacity</Th>
            <Th fontSize="10px" isNumeric>Gap</Th>
            <Th fontSize="10px">Resolved Cap</Th>
            <Th fontSize="10px">Flags</Th>
            <Th fontSize="10px" width="40px"></Th>
          </Tr>
        </Thead>
        <Tbody>
          {offerings.map((offering) => {
            const isExpanded = expandedRows.has(offering.id)
            const isDetailsLoading = loadingDetails.has(offering.id)
            const details = offeringDetails[offering.id]
            const isCancelled = offering.status === 'CANCELLED'

            const demandVal = Number(offering.demand) || 0
            const capTotal = Number(offering.capacity_total) || 0
            const gap = capTotal - demandVal
            const isDeficit = gap < 0

            const flagsRaw = offering.flags
            let flagsList = []
            if (Array.isArray(flagsRaw)) {
              flagsList = flagsRaw
            } else if (flagsRaw && typeof flagsRaw === 'object') {
              flagsList = Object.keys(flagsRaw).filter((k) => flagsRaw[k])
            } else if (typeof flagsRaw === 'string') {
              flagsList = [flagsRaw]
            }

            const hasNeedsResection = flagsList.includes('needs_resection') || offering.flag === 'needs_resection'
            const hasNoDemand = demandVal === 0 || flagsList.includes('no_demand')
            const hasOwnerUnresolved = flagsList.includes('owner_unresolved') || !offering.department
            const hasCapacityConflict = flagsList.includes('capacity_conflict')
            const hasAttributeMixed = flagsList.includes('attribute_mixed')

            return (
              <>
                <Tr
                  key={offering.id}
                  fontSize="xs"
                  opacity={isCancelled ? 0.5 : 1}
                  bg={isExpanded ? 'blue.50' : isCancelled ? '#FAFAFA' : undefined}
                  _hover={{ bg: isExpanded ? 'blue.50' : 'gray.50' }}
                  cursor="pointer"
                  onClick={() => toggleExpand(offering.id)}
                >
                  <Td px={2}>
                    <IconButton
                      size="xs"
                      variant="ghost"
                      icon={<Icon as={isExpanded ? ChevronDownIcon : ChevronRightIcon} boxSize={3.5} />}
                      aria-label="Expand offering"
                    />
                  </Td>
                  <Td fontWeight="600">{offering.batch}</Td>
                  <Td isNumeric>{offering.semester}</Td>
                  <Td>
                    <Text fontWeight="600">{offering.course_code}</Text>
                    {offering.course_title && (
                      <Text fontSize="10px" color="gray.500" noOfLines={1} maxW="220px">
                        {offering.course_title}
                      </Text>
                    )}
                  </Td>
                  <Td isNumeric>{offering.credits ?? '—'}</Td>
                  <Td color="gray.700" noOfLines={1} maxW="160px">
                    {offering.department || <Text color="red.400" fontStyle="italic">Unassigned</Text>}
                  </Td>
                  <Td isNumeric fontWeight="700">
                    <Tooltip
                      label={`Major: ${offering.demand_major ?? 0} · 2nd Major: ${offering.demand_sec_major ?? 0} · Minor: ${offering.demand_minor ?? 0}`}
                      hasArrow
                    >
                      <span>{demandVal}</span>
                    </Tooltip>
                  </Td>
                  <Td isNumeric>{offering.sections_count ?? offering.sections?.length ?? 0}</Td>
                  <Td isNumeric>{capTotal}</Td>
                  <Td isNumeric fontWeight="bold" color={isDeficit ? 'red.600' : 'green.600'}>
                    <Flex justify="flex-end" align="center" gap={1}>
                      {isDeficit && <Icon as={ExclamationTriangleIcon} boxSize={3.5} color="red.500" />}
                      <span>{gap >= 0 ? `+${gap}` : gap}</span>
                    </Flex>
                  </Td>
                  <Td>
                    <Flex align="center" gap={1}>
                      <Text>{offering.capacity_resolved ?? offering.capacity ?? 40}</Text>
                      {offering.capacity_source && (
                        <SourceBadge source={offering.capacity_source} />
                      )}
                    </Flex>
                  </Td>
                  <Td>
                    <Flex align="center" gap={1}>
                      {hasNeedsResection && (
                        <Tooltip label="Needs re-sectioning (capacity/credits changed)" hasArrow>
                          <Icon as={ArrowPathIcon} boxSize={3.5} color="orange.500" />
                        </Tooltip>
                      )}
                      {hasNoDemand && (
                        <Tooltip label="No demand recorded" hasArrow>
                          <Icon as={NoSymbolIcon} boxSize={3.5} color="gray.400" />
                        </Tooltip>
                      )}
                      {hasOwnerUnresolved && (
                        <Tooltip label="Course owner unresolved" hasArrow>
                          <Icon as={ExclamationTriangleIcon} boxSize={3.5} color="red.500" />
                        </Tooltip>
                      )}
                      {hasAttributeMixed && (
                        <Tooltip label="Attribute mixed (CORE_WINS applied)" hasArrow>
                          <Icon as={ArrowsRightLeftIcon} boxSize={3.5} color="purple.500" />
                        </Tooltip>
                      )}
                    </Flex>
                  </Td>
                  <Td onClick={(e) => e.stopPropagation()}>
                    <Menu isLazy placement="bottom-end">
                      <MenuButton
                        as={IconButton}
                        size="xs"
                        variant="ghost"
                        icon={<Icon as={EllipsisVerticalIcon} boxSize={4} />}
                        aria-label="Offering actions"
                      />
                      <MenuList fontSize="xs">
                        <MenuItem
                          icon={<Icon as={ArrowsPointingOutIcon} boxSize={3.5} />}
                          onClick={() => onResplitOffering?.(offering)}
                          isDisabled={!canStructEdit}
                        >
                          Re-split Offering…
                        </MenuItem>
                        <MenuItem
                          icon={<Icon as={PlusCircleIcon} boxSize={3.5} />}
                          onClick={() => onAddSection?.(offering)}
                          isDisabled={!canStructEdit}
                        >
                          Add Section…
                        </MenuItem>
                        <MenuItem
                          icon={<Icon as={PencilSquareIcon} boxSize={3.5} />}
                          onClick={() => onEditOffering?.(offering)}
                          isDisabled={!canStructEdit}
                        >
                          Edit Offering…
                        </MenuItem>
                        <MenuItem
                          onClick={() => handleReletter(offering)}
                          isDisabled={!canStructEdit}
                        >
                          Re-letter Sections…
                        </MenuItem>
                        <MenuDivider />
                        <MenuItem
                          onClick={() => handleToggleStatus(offering)}
                          isDisabled={!canStructEdit}
                          color={isCancelled ? 'green.600' : 'red.600'}
                        >
                          {isCancelled ? 'Reactivate Offering' : 'Cancel Offering'}
                        </MenuItem>
                      </MenuList>
                    </Menu>
                  </Td>
                </Tr>

                {/* Expanded Sections Sub-table */}
                {isExpanded && (
                  <Tr>
                    <Td colSpan={13} p={0} bg="gray.50">
                      <Collapse in={isExpanded} animateOpacity>
                        <Box p={4} borderBottom="1px solid #E2E8F0">
                          {isDetailsLoading ? (
                            <Flex justify="center" py={4}>
                              <Spinner size="sm" color="blue.500" />
                            </Flex>
                          ) : (
                            <Box>
                              {details?.preview_sizes && (
                                <Text fontSize="xs" color="gray.600" mb={2}>
                                  Engine sizing suggestion: <strong>{details.preview_sizes}</strong>
                                </Text>
                              )}
                              <Box border="1px solid #E2E8F0" borderRadius="8px" bg="white" overflow="hidden">
                                <Table size="xs" variant="simple">
                                  <Thead bg="gray.100">
                                    <Tr>
                                      <Th>Section ID</Th>
                                      <Th isNumeric>Capacity</Th>
                                      <Th isNumeric>Enrolled</Th>
                                      <Th>Primary Faculty</Th>
                                      <Th>Secondary Faculty</Th>
                                      <Th>Status / Source</Th>
                                      <Th>Remark</Th>
                                    </Tr>
                                  </Thead>
                                  <Tbody>
                                    {(details?.sections || []).length === 0 ? (
                                      <Tr>
                                        <Td colSpan={7} textAlign="center" py={3} color="gray.400">
                                          No sections generated yet. Use Re-split or Sectioning to generate sections.
                                        </Td>
                                      </Tr>
                                    ) : (
                                      (details?.sections || []).map((sec) => (
                                        <Tr key={sec.section_pk || sec.id} fontSize="xs">
                                          <Td fontWeight="bold" fontFamily="mono">{sec.section_id || '—'}</Td>
                                          <Td isNumeric>{sec.capacity}</Td>
                                          <Td isNumeric>{sec.enrolled ?? '—'}</Td>
                                          <Td>{sec.pf_name || <Text color="gray.400">—</Text>}</Td>
                                          <Td>{sec.sf_name || <Text color="gray.400">—</Text>}</Td>
                                          <Td>
                                            <Flex gap={1} align="center">
                                              <SourceBadge source={sec.source} />
                                              {sec.locked && <Badge colorScheme="blue" fontSize="9px">LOCKED</Badge>}
                                            </Flex>
                                          </Td>
                                          <Td color="gray.500" noOfLines={1} maxW="150px">{sec.remark || '—'}</Td>
                                        </Tr>
                                      ))
                                    )}
                                  </Tbody>
                                </Table>
                              </Box>
                            </Box>
                          )}
                        </Box>
                      </Collapse>
                    </Td>
                  </Tr>
                )}
              </>
            )
          })}
        </Tbody>
      </Table>
    </Box>
  )
}
