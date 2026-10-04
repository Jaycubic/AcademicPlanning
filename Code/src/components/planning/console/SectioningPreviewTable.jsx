// src/components/planning/console/SectioningPreviewTable.jsx
import { useMemo, useState } from 'react'
import {
  Box, Table, Thead, Tbody, Tr, Th, Td, Badge, Flex, Text, Tooltip,
  HStack, Input, SimpleGrid, Icon, Button,
} from '@chakra-ui/react'
import { ChevronUpIcon, ChevronDownIcon, MagnifyingGlassIcon } from '@heroicons/react/24/outline'
import { SourceBadge } from '../SourceBadge'

/**
 * Collapses array of sizes e.g. [40,40,40,40,40,40,30,30] into ["40×6", "30×2"]
 */
export function collapseSizes(sizes = []) {
  if (!sizes || sizes.length === 0) return []
  const groups = []
  let currentVal = sizes[0]
  let currentCount = 0

  for (const s of sizes) {
    if (s === currentVal) {
      currentCount++
    } else {
      groups.push(currentCount > 1 ? `${currentVal}×${currentCount}` : `${currentVal}`)
      currentVal = s
      currentCount = 1
    }
  }
  if (currentCount > 0) {
    groups.push(currentCount > 1 ? `${currentVal}×${currentCount}` : `${currentVal}`)
  }
  return groups
}

export function SectioningPreviewTable({ previewRows = [], summary = {} }) {
  const [filterText, setFilterText] = useState('')
  const [sortField, setSortField] = useState('batch')
  const [sortDir, setSortDir] = useState('ASC')

  function handleSort(field) {
    if (sortField === field) {
      setSortDir((d) => (d === 'ASC' ? 'DESC' : 'ASC'))
    } else {
      setSortField(field)
      setSortDir('ASC')
    }
  }

  const filtered = useMemo(() => {
    let list = previewRows || []
    if (filterText.trim()) {
      const q = filterText.toLowerCase()
      list = list.filter((r) =>
        (r.course_code && r.course_code.toLowerCase().includes(q)) ||
        (r.course_title && r.course_title.toLowerCase().includes(q)) ||
        (r.batch && r.batch.toLowerCase().includes(q))
      )
    }

    return [...list].sort((a, b) => {
      let va = a[sortField] ?? ''
      let vb = b[sortField] ?? ''
      if (typeof va === 'string') va = va.toLowerCase()
      if (typeof vb === 'string') vb = vb.toLowerCase()
      if (va < vb) return sortDir === 'ASC' ? -1 : 1
      if (va > vb) return sortDir === 'ASC' ? 1 : -1
      return 0
    })
  }, [previewRows, filterText, sortField, sortDir])

  return (
    <Box mt={3}>
      {/* Summary strip */}
      <Flex
        bg="blue.50"
        p={3}
        borderRadius="12px"
        align="center"
        justify="space-between"
        flexWrap="wrap"
        gap={3}
        mb={3}
      >
        <HStack spacing={4} fontSize="xs" color="blue.900" fontWeight="600" flexWrap="wrap">
          <Text>Offerings: <strong>{summary.offerings ?? previewRows.length}</strong></Text>
          <Text>Sections Created: <strong>{summary.sections_created ?? summary.created ?? 0}</strong></Text>
          <Text>Sections Updated: <strong>{summary.sections_updated ?? summary.updated ?? 0}</strong></Text>
          <Text>Cancelled: <strong>{summary.sections_cancelled ?? summary.cancelled ?? 0}</strong></Text>
        </HStack>

        <Input
          placeholder="Filter courses or batches…"
          value={filterText}
          onChange={(e) => setFilterText(e.target.value)}
          size="xs"
          maxW="220px"
          borderRadius="6px"
          bg="white"
        />
      </Flex>

      {/* Table */}
      <Box border="1px solid #E2E8F0" borderRadius="12px" maxH="350px" overflowY="auto" overflowX="auto">
        <Table size="sm" variant="simple">
          <Thead bg="gray.50" position="sticky" top={0} zIndex={1}>
            <Tr>
              <Th fontSize="10px" cursor="pointer" onClick={() => handleSort('batch')}>
                Batch {sortField === 'batch' && (sortDir === 'ASC' ? '▲' : '▼')}
              </Th>
              <Th fontSize="10px" isNumeric cursor="pointer" onClick={() => handleSort('semester')}>
                Sem {sortField === 'semester' && (sortDir === 'ASC' ? '▲' : '▼')}
              </Th>
              <Th fontSize="10px" cursor="pointer" onClick={() => handleSort('course_code')}>
                Course {sortField === 'course_code' && (sortDir === 'ASC' ? '▲' : '▼')}
              </Th>
              <Th fontSize="10px" isNumeric cursor="pointer" onClick={() => handleSort('demand')}>
                Demand {sortField === 'demand' && (sortDir === 'ASC' ? '▲' : '▼')}
              </Th>
              <Th fontSize="10px">Capacity</Th>
              <Th fontSize="10px">Sizes</Th>
              <Th fontSize="10px">Section IDs</Th>
            </Tr>
          </Thead>
          <Tbody>
            {filtered.map((row, idx) => {
              const sizesChips = collapseSizes(row.sizes || row.section_sizes)
              const sectionIds = row.section_ids || []
              const firstId = sectionIds[0]
              const lastId = sectionIds[sectionIds.length - 1]
              const idDisplay = sectionIds.length <= 2
                ? sectionIds.join(', ')
                : `${firstId} … ${lastId} (${sectionIds.length})`

              return (
                <Tr key={idx} fontSize="xs">
                  <Td fontWeight="600">{row.batch}</Td>
                  <Td isNumeric>{row.semester}</Td>
                  <Td>
                    <Text fontWeight="600">{row.course_code}</Text>
                    {row.course_title && (
                      <Text fontSize="10px" color="gray.500" noOfLines={1}>
                        {row.course_title}
                      </Text>
                    )}
                  </Td>
                  <Td isNumeric fontWeight="700">{row.demand}</Td>
                  <Td>
                    <Flex align="center" gap={1.5}>
                      <Text>{row.capacity}</Text>
                      {row.capacity_source && (
                        <SourceBadge source={row.capacity_source} />
                      )}
                    </Flex>
                  </Td>
                  <Td>
                    <Flex wrap="wrap" gap={1}>
                      {sizesChips.map((chip, cIdx) => (
                        <Badge key={cIdx} colorScheme="blue" variant="subtle" fontSize="10px" borderRadius="4px">
                          {chip}
                        </Badge>
                      ))}
                    </Flex>
                  </Td>
                  <Td fontFamily="mono" fontSize="11px">
                    <Tooltip label={sectionIds.join(', ')} hasArrow isDisabled={sectionIds.length <= 1}>
                      <Text color="gray.700" cursor="default">
                        {idDisplay || '—'}
                      </Text>
                    </Tooltip>
                  </Td>
                </Tr>
              )
            })}
          </Tbody>
        </Table>
      </Box>
    </Box>
  )
}
