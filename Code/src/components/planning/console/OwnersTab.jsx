// src/components/planning/console/OwnersTab.jsx
import { useState, useEffect, useCallback } from 'react'
import {
  Box, Flex, Text, Button, Table, Thead, Tbody, Tr, Th, Td,
  Input, Select, Switch, IconButton, Badge, SimpleGrid,
  Alert, AlertIcon, HStack, useToast, Textarea, Modal, ModalOverlay,
  ModalContent, ModalHeader, ModalBody, ModalFooter, ModalCloseButton,
  useDisclosure, Icon, Tooltip, ButtonGroup, Spinner,
} from '@chakra-ui/react'
import {
  MagnifyingGlassIcon, CheckCircleIcon, ExclamationTriangleIcon,
  ArrowUpTrayIcon, ChevronLeftIcon, ChevronRightIcon,
} from '@heroicons/react/24/outline'
import { cycleService } from '../../../services/planning/cycleService'
import { lookupService } from '../../../services/planning/lookupService'
import { parsePasted } from '../../../utils/planning/csvPaste'
import { describeError } from '../../../utils/planning/describeError'
import { useDebounced } from '../../../hooks/planning/useDebounced'

export function OwnersTab({ initialUnresolved = false }) {
  const toast = useToast()
  const pasteModal = useDisclosure()

  const [owners, setOwners] = useState([])
  const [totalOwners, setTotalOwners] = useState(0)
  const [unresolvedCount, setUnresolvedCount] = useState(0)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(50)
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebounced(search, 400)
  const [selectedDept, setSelectedDept] = useState('')
  const [unresolvedOnly, setUnresolvedOnly] = useState(initialUnresolved)

  const [departments, setDepartments] = useState([])
  const [schools, setSchools] = useState([])
  const [areas, setAreas] = useState([])
  const [isLoading, setIsLoading] = useState(false)

  const [pasteText, setPasteText] = useState('')
  const [pasteErrors, setPasteErrors] = useState([])
  const [isBulkSaving, setIsBulkSaving] = useState(false)

  // Load lookup options
  useEffect(() => {
    let mounted = true
    async function loadLookups() {
      try {
        const [depts, schs, ars] = await Promise.all([
          lookupService.departments(),
          lookupService.schools(),
          lookupService.areas(),
        ])
        if (mounted) {
          setDepartments(depts || [])
          setSchools(schs || [])
          setAreas(ars || [])
        }
      } catch (err) {
        console.error('Failed to load lookups', err)
      }
    }
    loadLookups()
    return () => { mounted = false }
  }, [])

  // Fetch owners
  const fetchOwners = useCallback(async () => {
    setIsLoading(true)
    try {
      const params = {
        page,
        limit: pageSize,
        q: debouncedSearch || undefined,
        department: selectedDept || undefined,
        unresolved: unresolvedOnly ? 'true' : undefined,
      }
      const res = await cycleService.listOwners(params)
      const data = res?.data ?? res ?? []
      const meta = res?.meta ?? {}
      setOwners(data)
      setTotalOwners(meta.total ?? data.length)
      if (meta.unresolved_count != null) {
        setUnresolvedCount(meta.unresolved_count)
      }
    } catch (err) {
      console.error('Failed to load course owners', err)
    } finally {
      setIsLoading(false)
    }
  }, [page, pageSize, debouncedSearch, selectedDept, unresolvedOnly])

  useEffect(() => {
    fetchOwners()
  }, [fetchOwners])

  // Inline update handler
  async function handleInlineUpdate(code, patch) {
    // Optimistic update
    const previous = [...owners]
    setOwners(owners.map((o) => (o.course_code === code ? { ...o, ...patch } : o)))

    try {
      const res = await cycleService.putOwner(code, patch)
      const updated = res?.data ?? res
      setOwners((curr) => curr.map((o) => (o.course_code === code ? { ...o, ...updated } : o)))
      if (res?.warnings && res.warnings.length > 0) {
        toast({ status: 'warning', title: res.warnings.join('; '), duration: 4000 })
      } else {
        toast({ status: 'success', title: `Updated owner for ${code}`, duration: 2000 })
      }
    } catch (err) {
      setOwners(previous)
      const { title, description } = describeError(err)
      toast({ status: 'error', title, description, duration: 4000, isClosable: true })
    }
  }

  function handleDeptChange(code, deptId) {
    const dept = departments.find((d) => String(d.id) === String(deptId))
    const school = schools.find((s) => String(s.id) === String(dept?.school_id))
    handleInlineUpdate(code, {
      department: dept?.name || null,
      school: school?.name || null,
    })
  }

  async function handlePasteSubmit() {
    if (!pasteText.trim()) return
    const { rows, errors } = parsePasted(pasteText, ['course_code', 'area', 'department', 'school'])
    if (errors && errors.length > 0) {
      setPasteErrors(errors)
      return
    }

    setIsBulkSaving(true)
    try {
      await cycleService.bulkOwners(rows)
      toast({ status: 'success', title: `Imported ${rows.length} course owner mappings`, duration: 3000 })
      pasteModal.onClose()
      setPasteText('')
      setPasteErrors([])
      fetchOwners()
    } catch (err) {
      const { title, description } = describeError(err)
      toast({ status: 'error', title, description, duration: 5000, isClosable: true })
    } finally {
      setIsBulkSaving(false)
    }
  }

  const totalPages = Math.max(1, Math.ceil(totalOwners / pageSize))

  return (
    <Box bg="white" border="1px solid #E2E8F0" borderRadius="16px" p={6} shadow="xs">
      {/* Header and stats */}
      <Flex justify="space-between" align={{ base: 'flex-start', md: 'center' }} direction={{ base: 'column', md: 'row' }} gap={3} mb={5}>
        <Box>
          <Text fontWeight="700" fontSize="md" color="gray.800">Course Owners</Text>
          <Text fontSize="xs" color="gray.500">
            Map course codes to academic departments and schools for HOD assignment.
          </Text>
        </Box>

        <HStack spacing={3}>
          <Box p={2.5} px={4} bg={unresolvedCount > 0 ? 'red.50' : 'green.50'} borderRadius="10px" border="1px solid" borderColor={unresolvedCount > 0 ? 'red.200' : 'green.200'}>
            <Text fontSize="10px" fontWeight="bold" color={unresolvedCount > 0 ? 'red.700' : 'green.700'}>
              UNRESOLVED COURSES
            </Text>
            <Text fontSize="lg" fontWeight="800" color={unresolvedCount > 0 ? 'red.600' : 'green.600'}>
              {unresolvedCount}
            </Text>
          </Box>

          <Button
            size="sm"
            variant="outline"
            leftIcon={<Icon as={ArrowUpTrayIcon} boxSize={4} />}
            onClick={pasteModal.onOpen}
            borderRadius="8px"
          >
            Paste from Excel
          </Button>
        </HStack>
      </Flex>

      {/* Toolbar */}
      <Flex justify="space-between" align="center" mb={4} flexWrap="wrap" gap={3}>
        <HStack spacing={3} flex="1" minW="260px">
          <Input
            placeholder="Search course code or area…"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1) }}
            size="sm"
            maxW="260px"
            borderRadius="8px"
          />

          <Select
            placeholder="All Departments"
            value={selectedDept}
            onChange={(e) => { setSelectedDept(e.target.value); setPage(1) }}
            size="sm"
            maxW="220px"
            borderRadius="8px"
          >
            {departments.map((d) => (
              <option key={d.id} value={d.name}>{d.name}</option>
            ))}
          </Select>
        </HStack>

        <HStack spacing={4}>
          <Flex align="center" gap={2}>
            <Switch
              size="sm"
              isChecked={unresolvedOnly}
              onChange={(e) => { setUnresolvedOnly(e.target.checked); setPage(1) }}
              colorScheme="red"
            />
            <Text fontSize="xs" fontWeight="600" color={unresolvedOnly ? 'red.600' : 'gray.600'}>
              Unresolved Only
            </Text>
          </Flex>

          <ButtonGroup size="xs" isAttached variant="outline">
            <IconButton
              icon={<Icon as={ChevronLeftIcon} boxSize={3.5} />}
              isDisabled={page <= 1 || isLoading}
              onClick={() => setPage((p) => p - 1)}
              aria-label="Previous page"
            />
            <Button isDisabled>{page} of {totalPages}</Button>
            <IconButton
              icon={<Icon as={ChevronRightIcon} boxSize={3.5} />}
              isDisabled={page >= totalPages || isLoading}
              onClick={() => setPage((p) => p + 1)}
              aria-label="Next page"
            />
          </ButtonGroup>
        </HStack>
      </Flex>

      {/* Table */}
      <Box border="1px solid #E2E8F0" borderRadius="12px" overflowX="auto" mb={4}>
        <Table size="sm" variant="simple">
          <Thead bg="gray.50">
            <Tr>
              <Th fontSize="10px">Status</Th>
              <Th fontSize="10px">Course Code</Th>
              <Th fontSize="10px">Academic Area</Th>
              <Th fontSize="10px">Department</Th>
              <Th fontSize="10px">School</Th>
              <Th fontSize="10px">Source</Th>
            </Tr>
          </Thead>
          <Tbody>
            {isLoading ? (
              <Tr>
                <Td colSpan={6} textAlign="center" py={8}>
                  <Spinner size="sm" color="blue.500" />
                </Td>
              </Tr>
            ) : owners.length === 0 ? (
              <Tr>
                <Td colSpan={6} textAlign="center" py={8} color="gray.400" fontSize="xs">
                  No course owner records found matching criteria.
                </Td>
              </Tr>
            ) : (
              owners.map((row) => {
                const isResolved = !!row.department && !!row.school
                return (
                  <Tr key={row.course_code} fontSize="xs">
                    <Td width="50px">
                      {isResolved ? (
                        <Icon as={CheckCircleIcon} boxSize={4} color="green.500" />
                      ) : (
                        <Tooltip label="Unresolved course owner" hasArrow>
                          <Icon as={ExclamationTriangleIcon} boxSize={4} color="red.500" />
                        </Tooltip>
                      )}
                    </Td>
                    <Td fontWeight="bold" fontFamily="mono">{row.course_code}</Td>
                    <Td minW="140px">
                      <Select
                        size="xs"
                        value={row.area || ''}
                        onChange={(e) => handleInlineUpdate(row.course_code, { area: e.target.value })}
                        borderRadius="6px"
                        placeholder="Select area..."
                      >
                        {areas.map((a) => {
                          const val = a.name || a.area_name || a.id
                          return <option key={val} value={val}>{val}</option>
                        })}
                      </Select>
                    </Td>
                    <Td minW="180px">
                      <Select
                        size="xs"
                        value={row.department || ''}
                        onChange={(e) => handleDeptChange(row.course_code, e.target.value)}
                        borderRadius="6px"
                        placeholder="Select department..."
                        isInvalid={!row.department}
                      >
                        {departments.map((d) => (
                          <option key={d.id} value={d.name}>{d.name}</option>
                        ))}
                      </Select>
                    </Td>
                    <Td minW="160px" color="gray.600">
                      {row.school || <Text color="red.400" fontStyle="italic">—</Text>}
                    </Td>
                    <Td color="gray.400" fontSize="10px">
                      {row.source || 'MANUAL'}
                    </Td>
                  </Tr>
                )
              })
            )}
          </Tbody>
        </Table>
      </Box>

      {/* Paste from Excel Modal */}
      <Modal isOpen={pasteModal.isOpen} onClose={pasteModal.onClose} size="lg" isCentered>
        <ModalOverlay backdropFilter="blur(4px)" />
        <ModalContent borderRadius="16px">
          <ModalHeader fontSize="md" fontWeight="bold">Paste Course Owners from Excel</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            <Text fontSize="xs" color="gray.600" mb={2}>
              Copy cells from Excel or TSV and paste below. Expected column order:<br />
              <strong>Course Code &bull; Area &bull; Department &bull; School</strong>
            </Text>
            <Textarea
              placeholder={"CS101\tComputer Science\tDepartment of CS\tSchool of Engineering"}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              rows={8}
              fontFamily="mono"
              fontSize="xs"
              borderRadius="8px"
            />
            {pasteErrors.length > 0 && (
              <Box mt={3} p={2} bg="red.50" borderRadius="8px">
                <Text fontSize="xs" fontWeight="bold" color="red.700">Parse Errors:</Text>
                {pasteErrors.map((e, idx) => (
                  <Text key={idx} fontSize="xs" color="red.600">Line {e.line}: {e.message}</Text>
                ))}
              </Box>
            )}
          </ModalBody>
          <ModalFooter gap={2}>
            <Button size="sm" variant="ghost" onClick={pasteModal.onClose}>Cancel</Button>
            <Button
              size="sm"
              colorScheme="blue"
              onClick={handlePasteSubmit}
              isLoading={isBulkSaving}
              borderRadius="8px"
            >
              Bulk Save Owners
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </Box>
  )
}
