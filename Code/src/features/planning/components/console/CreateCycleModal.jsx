// src/components/planning/console/CreateCycleModal.jsx
import { useState } from 'react'
import {
  Modal, ModalOverlay, ModalContent, ModalHeader, ModalFooter, ModalBody, ModalCloseButton,
  Button, FormControl, FormLabel, FormHelperText, FormErrorMessage,
  Input, Select, RadioGroup, Radio, Stack, NumberInput, NumberInputField,
  NumberInputStepper, NumberIncrementStepper, NumberDecrementStepper,
  useToast, SimpleGrid,
} from '@chakra-ui/react'
import { cycleService } from '../../../../services/planning/cycleService'
import { describeError } from '../../../../utils/planning/describeError'

export function CreateCycleModal({ isOpen, onClose, cycles = [], onCycleCreated }) {
  const toast = useToast()

  const [academicYear, setAcademicYear] = useState('')
  const [priorCycleId, setPriorCycleId] = useState('')
  const [defaultCapacity, setDefaultCapacity] = useState(40)
  const [minTailRatio, setMinTailRatio] = useState(0.75)
  const [strategy, setStrategy] = useState('FILL_THEN_REBALANCE')
  const [workloadCredits, setWorkloadCredits] = useState(12)

  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorCycleExists, setErrorCycleExists] = useState('')

  function handleAYChange(val) {
    setAcademicYear(val)
    setErrorCycleExists('')
  }

  const isValidAY = (() => {
    const match = /^(\d{4})-(\d{2})$/.exec(academicYear)
    return Boolean(match && Number(match[2]) === (Number(match[1]) + 1) % 100)
  })()

  async function handleSubmit(e) {
    e?.preventDefault()
    if (!isValidAY) return

    setIsSubmitting(true)
    setErrorCycleExists('')
    try {
      const payload = {
        academic_year: academicYear,
        annexure_academic_year: academicYear,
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
                placeholder="2027-28"
                value={academicYear}
                onChange={(e) => handleAYChange(e.target.value)}
                borderRadius="8px"
                size="sm"
                maxLength={7}
                inputMode="numeric"
                pattern="\d{4}-\d{2}"
              />
              {errorCycleExists ? (
                <FormErrorMessage fontSize="xs">{errorCycleExists}</FormErrorMessage>
              ) : academicYear.length > 0 && !isValidAY ? (
                <FormErrorMessage fontSize="xs">Format must be exactly YYYY-YY, with the second year one greater (e.g. 2025-26)</FormErrorMessage>
              ) : (
                <FormHelperText fontSize="xs">Format: YYYY-YY (e.g. 2025-26). No prefix or spaces.</FormHelperText>
              )}
              </FormControl>

              <FormControl>
                <FormLabel fontSize="sm" fontWeight="600">Annexure Academic Year</FormLabel>
                <Input value={academicYear} isReadOnly size="sm" borderRadius="8px" />
                <FormHelperText fontSize="xs">Always uses the selected cycle academic year.</FormHelperText>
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
