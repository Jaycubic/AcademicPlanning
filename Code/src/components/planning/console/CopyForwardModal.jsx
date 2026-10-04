// src/components/planning/console/CopyForwardModal.jsx
import { useState, useEffect } from 'react'
import {
  Modal, ModalOverlay, ModalContent, ModalHeader, ModalFooter, ModalBody, ModalCloseButton,
  Button, FormControl, FormLabel, FormHelperText, RadioGroup, Radio, Stack,
  Select, Menu, MenuButton, MenuList, MenuItem, Checkbox, Box, Text, Flex,
  Tag, TagLabel, TagCloseButton, useToast, SimpleGrid,
} from '@chakra-ui/react'
import { ChevronDownIcon } from '@heroicons/react/24/outline'
import { gridService } from '../../../services/planning/gridService'
import { lookupService } from '../../../services/planning/lookupService'
import { pipelineService } from '../../../services/planning/pipelineService'
import { describeError } from '../../../utils/planning/describeError'

export function CopyForwardModal({
  isOpen,
  onClose,
  cycle,
  cycles = [],
  onSubmitJob,
}) {
  const toast = useToast()

  const [sourceType, setSourceType] = useState('PRIOR_CYCLE')
  const [sourceCycleId, setSourceCycleId] = useState(cycle?.prior_cycle_id || '')
  const [foundationAY, setFoundationAY] = useState('')
  const [facultyOption, setFacultyOption] = useState('REGULAR_ONLY')
  const [selectedBatches, setSelectedBatches] = useState([])
  const [availableBatches, setAvailableBatches] = useState([])
  const [availableAYs, setAvailableAYs] = useState([])
  const [isSubmitting, setIsSubmitting] = useState(false)

  // Sync default prior cycle when opened
  useEffect(() => {
    if (cycle?.prior_cycle_id) {
      setSourceCycleId(cycle.prior_cycle_id)
    }
  }, [cycle])

  // Load batches when source cycle changes
  useEffect(() => {
    if (!isOpen || sourceType !== 'PRIOR_CYCLE' || !sourceCycleId) return
    let mounted = true
    async function loadBatches() {
      try {
        const res = await gridService.unique(sourceCycleId, 'batch')
        if (mounted) {
          const list = res?.data ?? res ?? []
          setAvailableBatches(list)
        }
      } catch (err) {
        console.error('Failed to load source cycle batches', err)
      }
    }
    loadBatches()
    return () => { mounted = false }
  }, [isOpen, sourceType, sourceCycleId])

  // Load AYs for foundation core
  useEffect(() => {
    if (!isOpen || sourceType !== 'FOUNDATION_CORE') return
    let mounted = true
    async function loadAYs() {
      try {
        const list = await lookupService.academicYears()
        if (mounted) {
          setAvailableAYs(list || [])
          if (list && list.length > 0 && !foundationAY) {
            setFoundationAY(list[0].id || list[0].name)
          }
        }
      } catch (err) {
        console.error('Failed to load AYs', err)
      }
    }
    loadAYs()
    return () => { mounted = false }
  }, [isOpen, sourceType])

  function toggleBatch(b) {
    if (selectedBatches.includes(b)) {
      setSelectedBatches(selectedBatches.filter((x) => x !== b))
    } else {
      setSelectedBatches([...selectedBatches, b])
    }
  }

  async function handleSubmit(e) {
    e?.preventDefault()
    setIsSubmitting(true)
    try {
      const opts = {
        source_type: sourceType,
        source_cycle_id: sourceType === 'PRIOR_CYCLE' ? Number(sourceCycleId) : undefined,
        foundation_academic_year: sourceType === 'FOUNDATION_CORE' ? foundationAY : undefined,
        faculty_option: facultyOption,
        batches: selectedBatches.length > 0 ? selectedBatches : undefined,
      }

      const res = await pipelineService.runCopyForward(cycle.id, opts)
      const jobId = res?.data?.job_id ?? res?.job_id
      if (jobId) {
        onSubmitJob?.(jobId)
      } else {
        toast({ status: 'success', title: 'Copy forward completed', duration: 3000 })
      }
      onClose()
    } catch (err) {
      const { title, description } = describeError(err)
      toast({ status: 'error', title, description, duration: 5000, isClosable: true })
    } finally {
      setIsSubmitting(false)
    }
  }

  const otherCycles = cycles.filter((c) => c.id !== cycle?.id)

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="lg" isCentered>
      <ModalOverlay backdropFilter="blur(4px)" />
      <ModalContent as="form" onSubmit={handleSubmit} borderRadius="16px">
        <ModalHeader fontSize="lg" fontWeight="bold">Copy Forward Planning Data</ModalHeader>
        <ModalCloseButton />

        <ModalBody>
          <Stack spacing={4}>
            <FormControl isRequired>
              <FormLabel fontSize="sm" fontWeight="600">Source</FormLabel>
              <RadioGroup value={sourceType} onChange={setSourceType} size="sm">
                <Stack direction="row" spacing={4}>
                  <Radio value="PRIOR_CYCLE">Prior Cycle</Radio>
                  <Radio value="FOUNDATION_CORE">Foundation Core Planning</Radio>
                </Stack>
              </RadioGroup>
            </FormControl>

            {sourceType === 'PRIOR_CYCLE' ? (
              <FormControl isRequired>
                <FormLabel fontSize="sm" fontWeight="600">Select Prior Cycle</FormLabel>
                <Select
                  value={sourceCycleId}
                  onChange={(e) => setSourceCycleId(e.target.value)}
                  size="sm"
                  borderRadius="8px"
                  placeholder="Select source cycle..."
                >
                  {otherCycles.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.academic_year} {c.is_baseline ? '(Baseline)' : `(${c.status})`}
                    </option>
                  ))}
                </Select>
              </FormControl>
            ) : (
              <FormControl isRequired>
                <FormLabel fontSize="sm" fontWeight="600">Foundation Academic Year</FormLabel>
                <Select
                  value={foundationAY}
                  onChange={(e) => setFoundationAY(e.target.value)}
                  size="sm"
                  borderRadius="8px"
                >
                  {availableAYs.map((a) => {
                    const val = a.id || a.name
                    return <option key={val} value={val}>{val}</option>
                  })}
                </Select>
              </FormControl>
            )}

            <FormControl isRequired>
              <FormLabel fontSize="sm" fontWeight="600">Copy Faculty Assignments</FormLabel>
              <RadioGroup value={facultyOption} onChange={setFacultyOption} size="sm">
                <Stack direction="column" spacing={1.5}>
                  <Radio value="NONE">None — create sections without faculty</Radio>
                  <Radio value="REGULAR_ONLY">Regular only (default)</Radio>
                  <Radio value="ALL">All (Regular, Visiting, Adjunct)</Radio>
                </Stack>
              </RadioGroup>
              <FormHelperText fontSize="xs">Remarks and section audit history are never copied.</FormHelperText>
            </FormControl>

            {sourceType === 'PRIOR_CYCLE' && (
              <FormControl>
                <FormLabel fontSize="sm" fontWeight="600">Filter by Batches (optional)</FormLabel>
                <Menu closeOnSelect={false}>
                  <MenuButton as={Button} size="sm" variant="outline" rightIcon={<ChevronDownIcon />} w="100%" textAlign="left" borderRadius="8px">
                    {selectedBatches.length === 0 ? 'All batches' : `${selectedBatches.length} batch(es) selected`}
                  </MenuButton>
                  <MenuList maxH="200px" overflowY="auto">
                    {availableBatches.map((b) => (
                      <MenuItem key={b} onClick={() => toggleBatch(b)} fontSize="xs">
                        <Checkbox isChecked={selectedBatches.includes(b)} pointerEvents="none" mr={2} size="sm">
                          {b}
                        </Checkbox>
                      </MenuItem>
                    ))}
                  </MenuList>
                </Menu>
                {selectedBatches.length > 0 && (
                  <Flex wrap="wrap" gap={1} mt={2}>
                    {selectedBatches.map((b) => (
                      <Tag key={b} size="sm" borderRadius="full" variant="subtle" colorScheme="blue">
                        <TagLabel fontSize="xs">{b}</TagLabel>
                        <TagCloseButton onClick={() => toggleBatch(b)} />
                      </Tag>
                    ))}
                  </Flex>
                )}
                <FormHelperText fontSize="xs">Leave empty to copy all batches from the source cycle.</FormHelperText>
              </FormControl>
            )}
          </Stack>
        </ModalBody>

        <ModalFooter gap={2}>
          <Button variant="ghost" size="sm" onClick={onClose} isDisabled={isSubmitting}>
            Cancel
          </Button>
          <Button
            type="submit"
            colorScheme="blue"
            size="sm"
            isLoading={isSubmitting}
            isDisabled={sourceType === 'PRIOR_CYCLE' && !sourceCycleId}
            borderRadius="8px"
          >
            Start Copy Forward
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  )
}
