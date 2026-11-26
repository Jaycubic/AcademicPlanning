// src/components/planning/console/PoliciesTab.jsx
import { useState, useEffect } from 'react'
import {
  Box, Flex, Text, Button, Table, Thead, Tbody, Tr, Th, Td,
  Input, Select, NumberInput, NumberInputField, IconButton, Badge,
  Alert, AlertIcon, HStack, useToast, Textarea, Modal, ModalOverlay,
  ModalContent, ModalHeader, ModalBody, ModalFooter, ModalCloseButton,
  useDisclosure, Icon,
} from '@chakra-ui/react'
import { PlusIcon, TrashIcon, ArrowUpTrayIcon, ArrowRightIcon } from '@heroicons/react/24/outline'
import { cycleService } from '../../../../services/planning/cycleService'
import { gridService } from '../../../../services/planning/gridService'
import { lookupService } from '../../../../services/planning/lookupService'
import { parsePasted } from '../../../../utils/planning/csvPaste'
import { describeError } from '../../../../utils/planning/describeError'

const PRECEDENCE_STEPS = [
  { step: 1, label: 'Section Override' },
  { step: 2, label: 'Batch + Course' },
  { step: 3, label: 'Course Code' },
  { step: 4, label: 'Academic Area' },
  { step: 5, label: 'Annexure Rule' },
  { step: 6, label: 'Cycle Default' },
]

export function PoliciesTab({ cycle, isLocked, onNavigateToTab }) {
  const toast = useToast()
  const pasteModal = useDisclosure()

  const [policies, setPolicies] = useState([])
  const [batches, setBatches] = useState([])
  const [areas, setAreas] = useState([])
  const [isLoading, setIsLoading] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [isDirty, setIsDirty] = useState(false)

  const [pasteText, setPasteText] = useState('')
  const [pasteErrors, setPasteErrors] = useState([])

  // Load policies, batches, areas
  useEffect(() => {
    if (!cycle?.id) return
    let mounted = true
    async function loadData() {
      setIsLoading(true)
      try {
        const [polRes, batchRes, areaRes] = await Promise.all([
          cycleService.getPolicies(cycle.id),
          gridService.unique(cycle.id, 'batch').catch(() => ({ data: [] })),
          lookupService.areas().catch(() => []),
        ])

        if (mounted) {
          const list = polRes?.data ?? polRes ?? []
          setPolicies(list)
          setBatches(batchRes?.data ?? batchRes ?? [])
          setAreas(areaRes || [])
          setIsDirty(false)
        }
      } catch (err) {
        console.error('Failed to load policies', err)
      } finally {
        if (mounted) setIsLoading(false)
      }
    }
    loadData()
    return () => { mounted = false }
  }, [cycle?.id])

  function handleAddRow() {
    setPolicies([
      ...policies,
      {
        id: `temp-${Date.now()}`,
        batch: '',
        course_code: '',
        area: '',
        capacity: 40,
        min_tail_ratio: '',
        notes: '',
      },
    ])
    setIsDirty(true)
  }

  function handleUpdateRow(idx, field, value) {
    const updated = [...policies]
    updated[idx] = { ...updated[idx], [field]: value }
    setPolicies(updated)
    setIsDirty(true)
  }

  function handleDeleteRow(idx) {
    const updated = policies.filter((_, i) => i !== idx)
    setPolicies(updated)
    setIsDirty(true)
  }

  function handlePasteSubmit() {
    if (!pasteText.trim()) return
    const { rows, errors } = parsePasted(pasteText, ['batch', 'course_code', 'area', 'capacity', 'min_tail_ratio', 'notes'])
    if (errors && errors.length > 0) {
      setPasteErrors(errors)
      return
    }

    const newRows = rows.map((r, i) => ({
      id: `pasted-${Date.now()}-${i}`,
      batch: r.batch || '',
      course_code: (r.course_code || '').toUpperCase(),
      area: r.area || '',
      capacity: Number(r.capacity) || 40,
      min_tail_ratio: r.min_tail_ratio ? Number(r.min_tail_ratio) : '',
      notes: r.notes || '',
    }))

    setPolicies([...policies, ...newRows])
    setIsDirty(true)
    setPasteText('')
    setPasteErrors([])
    pasteModal.onClose()
    toast({ status: 'info', title: `Appended ${newRows.length} policies from clipboard`, duration: 3000 })
  }

  // Duplicate check
  const duplicates = new Set()
  const seen = new Map()
  policies.forEach((p, idx) => {
    const key = `${p.batch || ''}|${(p.course_code || '').toUpperCase()}|${p.area || ''}`
    if (seen.has(key)) {
      duplicates.add(idx)
      duplicates.add(seen.get(key))
    } else {
      seen.set(key, idx)
    }
  })

  async function handleSave() {
    if (!cycle?.id) return
    // Validate rows: must have at least one scope key and capacity > 0
    for (let i = 0; i < policies.length; i++) {
      const p = policies[i]
      if (!p.batch && !p.course_code && !p.area) {
        toast({ status: 'error', title: `Row #${i + 1} must specify at least Batch, Course Code, or Area`, duration: 4000 })
        return
      }
      if (!p.capacity || Number(p.capacity) <= 0) {
        toast({ status: 'error', title: `Row #${i + 1} must have a valid capacity`, duration: 4000 })
        return
      }
    }

    setIsSaving(true)
    try {
      const cleaned = policies.map((p) => ({
        batch: p.batch ? p.batch.trim() : null,
        course_code: p.course_code ? p.course_code.trim().toUpperCase() : null,
        area: p.area ? p.area.trim() : null,
        capacity: Number(p.capacity),
        min_tail_ratio: p.min_tail_ratio ? Number(p.min_tail_ratio) : null,
        notes: p.notes ? p.notes.trim() : null,
      }))

      await cycleService.putPolicies(cycle.id, cleaned)
      toast({
        status: 'success',
        title: 'Policies saved',
        description: 'Re-run sectioning to apply these policies.',
        duration: 4000,
      })
      setIsDirty(false)
    } catch (err) {
      const { title, description } = describeError(err)
      toast({ status: 'error', title, description, duration: 5000, isClosable: true })
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <Box bg="white" border="1px solid #E2E8F0" borderRadius="16px" p={6} shadow="xs">
      {/* Precedence Ladder Explainer Card */}
      <Box bg="gray.50" border="1px solid #E2E8F0" borderRadius="12px" p={4} mb={5}>
        <Text fontSize="xs" fontWeight="700" color="gray.700" mb={2}>
          CAPACITY RESOLUTION PRECEDENCE LADDER (HIGH TO LOW):
        </Text>
        <Flex wrap="wrap" gap={2} align="center">
          {PRECEDENCE_STEPS.map((step, idx) => (
            <Flex key={step.step} align="center" gap={1.5}>
              <Badge
                colorScheme="blue"
                variant="subtle"
                fontSize="11px"
                py={1}
                px={2.5}
                borderRadius="6px"
              >
                {step.step}. {step.label}
              </Badge>
              {idx < PRECEDENCE_STEPS.length - 1 && (
                <Text fontSize="xs" color="gray.400" fontWeight="bold">›</Text>
              )}
            </Flex>
          ))}
        </Flex>
      </Box>

      {/* Toolbar */}
      <Flex justify="space-between" align="center" mb={4} flexWrap="wrap" gap={2}>
        <HStack spacing={2}>
          <Button
            size="sm"
            colorScheme="blue"
            leftIcon={<Icon as={PlusIcon} boxSize={4} />}
            onClick={handleAddRow}
            isDisabled={isLocked}
            borderRadius="8px"
          >
            Add Policy
          </Button>
          <Button
            size="sm"
            variant="outline"
            leftIcon={<Icon as={ArrowUpTrayIcon} boxSize={4} />}
            onClick={pasteModal.onOpen}
            isDisabled={isLocked}
            borderRadius="8px"
          >
            Paste from Excel
          </Button>
        </HStack>

        <Text fontSize="xs" color="gray.500">
          {policies.length} override {policies.length === 1 ? 'rule' : 'rules'} defined
        </Text>
      </Flex>

      {/* Table */}
      <Box border="1px solid #E2E8F0" borderRadius="12px" overflowX="auto" mb={6}>
        <Table size="sm" variant="simple">
          <Thead bg="gray.50">
            <Tr>
              <Th fontSize="10px">#</Th>
              <Th fontSize="10px">Batch</Th>
              <Th fontSize="10px">Course Code</Th>
              <Th fontSize="10px">Academic Area</Th>
              <Th fontSize="10px" isNumeric>Capacity</Th>
              <Th fontSize="10px" isNumeric>Min Tail Ratio</Th>
              <Th fontSize="10px">Notes</Th>
              <Th fontSize="10px" width="40px"></Th>
            </Tr>
          </Thead>
          <Tbody>
            {policies.length === 0 ? (
              <Tr>
                <Td colSpan={8} textAlign="center" py={6} color="gray.400" fontSize="xs">
                  No capacity override policies defined yet. Using cycle default ({cycle?.default_capacity ?? 40}).
                </Td>
              </Tr>
            ) : (
              policies.map((p, idx) => {
                const isDup = duplicates.has(idx)
                return (
                  <Tr key={p.id || idx} bg={isDup ? 'red.50' : undefined} fontSize="xs">
                    <Td color="gray.400" fontSize="10px">{idx + 1}</Td>
                    <Td minW="140px">
                      <Select
                        size="xs"
                        value={p.batch || ''}
                        onChange={(e) => handleUpdateRow(idx, 'batch', e.target.value)}
                        placeholder="Any batch"
                        borderRadius="6px"
                        isDisabled={isLocked}
                      >
                        {batches.map((b) => (
                          <option key={b} value={b}>{b}</option>
                        ))}
                      </Select>
                    </Td>
                    <Td minW="130px">
                      <Input
                        size="xs"
                        placeholder="e.g. CS101"
                        value={p.course_code || ''}
                        onChange={(e) => handleUpdateRow(idx, 'course_code', e.target.value.toUpperCase())}
                        borderRadius="6px"
                        isDisabled={isLocked}
                        fontFamily="mono"
                      />
                    </Td>
                    <Td minW="140px">
                      <Select
                        size="xs"
                        value={p.area || ''}
                        onChange={(e) => handleUpdateRow(idx, 'area', e.target.value)}
                        placeholder="Any area"
                        borderRadius="6px"
                        isDisabled={isLocked}
                      >
                        {areas.map((a) => {
                          const val = a.name || a.area_name || a.id
                          return <option key={val} value={val}>{val}</option>
                        })}
                      </Select>
                    </Td>
                    <Td isNumeric minW="100px">
                      <NumberInput
                        size="xs"
                        min={1}
                        max={1000}
                        value={p.capacity}
                        onChange={(_, v) => handleUpdateRow(idx, 'capacity', v)}
                        borderRadius="6px"
                        isDisabled={isLocked}
                      >
                        <NumberInputField borderRadius="6px" />
                      </NumberInput>
                    </Td>
                    <Td isNumeric minW="100px">
                      <NumberInput
                        size="xs"
                        min={0.1}
                        max={1.0}
                        step={0.05}
                        value={p.min_tail_ratio}
                        onChange={(_, v) => handleUpdateRow(idx, 'min_tail_ratio', v)}
                        borderRadius="6px"
                        placeholder="default"
                        isDisabled={isLocked}
                      >
                        <NumberInputField borderRadius="6px" />
                      </NumberInput>
                    </Td>
                    <Td minW="160px">
                      <Input
                        size="xs"
                        placeholder="Reason / Notes"
                        value={p.notes || ''}
                        onChange={(e) => handleUpdateRow(idx, 'notes', e.target.value)}
                        borderRadius="6px"
                        isDisabled={isLocked}
                      />
                    </Td>
                    <Td>
                      <IconButton
                        size="xs"
                        icon={<Icon as={TrashIcon} boxSize={3.5} />}
                        colorScheme="red"
                        variant="ghost"
                        onClick={() => handleDeleteRow(idx)}
                        isDisabled={isLocked}
                        aria-label="Delete policy"
                      />
                    </Td>
                  </Tr>
                )
              })
            )}
          </Tbody>
        </Table>
      </Box>

      {/* Sticky Save Footer */}
      {isDirty && (
        <Flex
          position="sticky"
          bottom={2}
          bg="white"
          p={3}
          borderRadius="12px"
          border="1px solid #CBD5E1"
          shadow="md"
          justify="space-between"
          align="center"
          zIndex={10}
        >
          <Text fontSize="xs" fontWeight="600" color="gray.600">
            Unsaved policy changes. Click Save to persist.
          </Text>
          <HStack spacing={2}>
            <Button
              size="sm"
              colorScheme="blue"
              onClick={handleSave}
              isLoading={isSaving}
              borderRadius="8px"
            >
              Save Policies
            </Button>
            <Button
              size="sm"
              variant="outline"
              rightIcon={<Icon as={ArrowRightIcon} boxSize={3.5} />}
              onClick={() => onNavigateToTab?.('pipeline')}
            >
              Go to Pipeline
            </Button>
          </HStack>
        </Flex>
      )}

      {/* Paste from Excel Modal */}
      <Modal isOpen={pasteModal.isOpen} onClose={pasteModal.onClose} size="lg" isCentered>
        <ModalOverlay backdropFilter="blur(4px)" />
        <ModalContent borderRadius="16px">
          <ModalHeader fontSize="md" fontWeight="bold">Paste Policies from Excel</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            <Text fontSize="xs" color="gray.600" mb={2}>
              Copy cells from Excel or TSV and paste below. Expected column order:<br />
              <strong>Batch &bull; Course Code &bull; Area &bull; Capacity &bull; Min Tail Ratio &bull; Notes</strong>
            </Text>
            <Textarea
              placeholder={"UG2024\tCS101\tCS\t60\t0.75\tLab course capacity"}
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
            <Button size="sm" colorScheme="blue" onClick={handlePasteSubmit} borderRadius="8px">
              Import Rows
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </Box>
  )
}
