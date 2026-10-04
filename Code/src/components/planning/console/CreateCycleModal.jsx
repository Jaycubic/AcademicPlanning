// src/components/planning/console/CreateCycleModal.jsx
import { useState, useEffect } from 'react'
import {
  Modal, ModalOverlay, ModalContent, ModalHeader, ModalFooter, ModalBody, ModalCloseButton,
  Button, FormControl, FormLabel, FormHelperText, FormErrorMessage,
  Input, Select, RadioGroup, Radio, Stack, NumberInput, NumberInputField,
  NumberInputStepper, NumberIncrementStepper, NumberDecrementStepper,
  useToast, SimpleGrid,
} from '@chakra-ui/react'
import { lookupService } from '../../../services/planning/lookupService'
import { cycleService } from '../../../services/planning/cycleService'
import { describeError } from '../../../utils/planning/describeError'

export function CreateCycleModal({ isOpen, onClose, cycles = [], onCycleCreated }) {
  const toast = useToast()

  const [academicYear, setAcademicYear] = useState('')
  const [annexureAY, setAnnexureAY] = useState('')
  const [priorCycleId, setPriorCycleId] = useState('')
  const [defaultCapacity, setDefaultCapacity] = useState(40)
  const [minTailRatio, setMinTailRatio] = useState(0.75)
  const [strategy, setStrategy] = useState('FILL_THEN_REBALANCE')
  const [workloadCredits, setWorkloadCredits] = useState(12)

  const [availableAYs, setAvailableAYs] = useState([])
  const [isLoadingAYs, setIsLoadingAYs] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorCycleExists, setErrorCycleExists] = useState('')

  useEffect(() => {
    if (!isOpen) return
    let mounted = true
    async function loadAYs() {
      setIsLoadingAYs(true)
      try {
        const ays = await lookupService.academicYears()
        if (mounted) {
          setAvailableAYs(ays || [])
          if (ays && ays.length > 0 && !annexureAY) {
            setAnnexureAY(ays[0].id || ays[0].name)
          }
        }
      } catch (err) {
        console.error('Failed to load academic years', err)
      } finally {
        if (mounted) setIsLoadingAYs(false)
      }
    }
    loadAYs()
  }, [isOpen])

  function handleAYChange(val) {
    setAcademicYear(val)
    setErrorCycleExists('')
    // If val is like "AY 2027-28", stripped is "2027-28"
    const stripped = val.replace(/^AY\s*/i, '').trim()
    const match = availableAYs.find((a) => (a.id || a.name) === stripped)
    if (match) {
      setAnnexureAY(match.id || match.name)
    } else if (stripped) {
      setAnnexureAY(stripped)
    }
  }

  const isValidAY = /^AY \d{4}-\d{2}$/.test(academicYear.trim())

  async function handleSubmit(e) {
    e?.preventDefault()
    if (!isValidAY) return

    setIsSubmitting(true)
    setErrorCycleExists('')
    try {
      const payload = {
        academic_year: academicYear.trim(),
        annexure_academic_year: annexureAY.trim(),
        prior_cycle_id: priorCycleId ? Number(priorCycleId) : null,
        default_capacity: Number(defaultCapacity),
        min_tail_ratio: Number(minTailRatio),
        sectioning_strategy: strategy,
        workload_credits_per_faculty: Number(workloadCredits),
      }

      const res = await cycleService.create(payload)
      const newCycle = res?.data ?? res
      toast({
        status: 'success',
        title: 'Planning cycle created',
        description: `Created cycle for ${newCycle?.academic_year || academicYear}`,
        duration: 3000,
      })
      onCycleCreated?.(newCycle?.id)
      onClose()
    } catch (err) {
      if (err?.code === 'CYCLE_EXISTS' || err?.status === 409) {
        setErrorCycleExists(`Cycle for ${academicYear} already exists.`)
      } else {
        const { title, description } = describeError(err)
        toast({ status: 'error', title, description, duration: 5000, isClosable: true })
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="lg" isCentered>
      <ModalOverlay backdropFilter="blur(4px)" />
      <ModalContent as="form" onSubmit={handleSubmit} borderRadius="16px">
        <ModalHeader fontSize="lg" fontWeight="bold">Create Planning Cycle</ModalHeader>
        <ModalCloseButton />

        <ModalBody>
          <Stack spacing={4}>
            <FormControl isRequired isInvalid={!!errorCycleExists || (academicYear.length > 0 && !isValidAY)}>
              <FormLabel fontSize="sm" fontWeight="600">Academic Year</FormLabel>
              <Input
                placeholder="AY 2027-28"
                value={academicYear}
                onChange={(e) => handleAYChange(e.target.value)}
                borderRadius="8px"
                size="sm"
              />
              {errorCycleExists ? (
                <FormErrorMessage fontSize="xs">{errorCycleExists}</FormErrorMessage>
              ) : academicYear.length > 0 && !isValidAY ? (
                <FormErrorMessage fontSize="xs">Format must be &quot;AY YYYY-YY&quot; (e.g. AY 2027-28)</FormErrorMessage>
              ) : (
                <FormHelperText fontSize="xs">Format: AY 2027-28</FormHelperText>
              )}
            </FormControl>

            <FormControl isRequired>
              <FormLabel fontSize="sm" fontWeight="600">Annexure Academic Year</FormLabel>
              <Select
                value={annexureAY}
                onChange={(e) => setAnnexureAY(e.target.value)}
                size="sm"
                borderRadius="8px"
                isDisabled={isLoadingAYs}
              >
                {availableAYs.map((ay) => {
                  const val = ay.id || ay.name
                  return <option key={val} value={val}>{val}</option>
                })}
                {/* Fallback option if custom value typed */}
                {annexureAY && !availableAYs.some((a) => (a.id || a.name) === annexureAY) && (
                  <option value={annexureAY}>{annexureAY}</option>
                )}
              </Select>
              <FormHelperText fontSize="xs">Value used to read the course-allocation ledger</FormHelperText>
            </FormControl>

            <FormControl>
              <FormLabel fontSize="sm" fontWeight="600">Prior Cycle (optional)</FormLabel>
              <Select
                value={priorCycleId}
                onChange={(e) => setPriorCycleId(e.target.value)}
                size="sm"
                borderRadius="8px"
                placeholder="None — start fresh"
              >
                {cycles.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.academic_year} {c.is_baseline ? '(Baseline)' : `(${c.status})`}
                  </option>
                ))}
              </Select>
              <FormHelperText fontSize="xs">Used as source for copy-forward</FormHelperText>
            </FormControl>

            <SimpleGrid columns={2} spacing={3}>
              <FormControl isRequired>
                <FormLabel fontSize="sm" fontWeight="600">Default Capacity</FormLabel>
                <NumberInput
                  size="sm"
                  min={1}
                  max={1000}
                  value={defaultCapacity}
                  onChange={(_, val) => setDefaultCapacity(val)}
                  borderRadius="8px"
                >
                  <NumberInputField borderRadius="8px" />
                  <NumberInputStepper>
                    <NumberIncrementStepper />
                    <NumberDecrementStepper />
                  </NumberInputStepper>
                </NumberInput>
              </FormControl>

              <FormControl isRequired>
                <FormLabel fontSize="sm" fontWeight="600">Min Tail Ratio</FormLabel>
                <NumberInput
                  size="sm"
                  min={0.1}
                  max={1.0}
                  step={0.05}
                  value={minTailRatio}
                  onChange={(_, val) => setMinTailRatio(val)}
                  borderRadius="8px"
                >
                  <NumberInputField borderRadius="8px" />
                  <NumberInputStepper>
                    <NumberIncrementStepper />
                    <NumberDecrementStepper />
                  </NumberInputStepper>
                </NumberInput>
              </FormControl>
            </SimpleGrid>

            <SimpleGrid columns={2} spacing={3}>
              <FormControl isRequired>
                <FormLabel fontSize="sm" fontWeight="600">Faculty Workload (credits)</FormLabel>
                <NumberInput
                  size="sm"
                  min={1}
                  max={40}
                  value={workloadCredits}
                  onChange={(_, val) => setWorkloadCredits(val)}
                  borderRadius="8px"
                >
                  <NumberInputField borderRadius="8px" />
                  <NumberInputStepper>
                    <NumberIncrementStepper />
                    <NumberDecrementStepper />
                  </NumberInputStepper>
                </NumberInput>
                <FormHelperText fontSize="xs">Default 12 credits/faculty</FormHelperText>
              </FormControl>

              <FormControl isRequired>
                <FormLabel fontSize="sm" fontWeight="600">Sectioning Strategy</FormLabel>
                <RadioGroup value={strategy} onChange={setStrategy} size="sm">
                  <Stack direction="column" spacing={1} pt={1}>
                    <Radio value="FILL_THEN_REBALANCE">Fill then rebalance</Radio>
                    <Radio value="EVEN">Even sections</Radio>
                  </Stack>
                </RadioGroup>
              </FormControl>
            </SimpleGrid>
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
            isDisabled={!isValidAY}
            borderRadius="8px"
          >
            Create Cycle
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  )
}
