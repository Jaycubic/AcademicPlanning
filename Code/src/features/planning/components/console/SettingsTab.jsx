// src/components/planning/console/SettingsTab.jsx
import { useState, useEffect } from 'react'
import {
  Box, Flex, Text, Button, FormControl, FormLabel, FormHelperText,
  Input, Select, Switch, Slider, SliderTrack, SliderFilledTrack, SliderThumb,
  NumberInput, NumberInputField, NumberInputStepper, NumberIncrementStepper, NumberDecrementStepper,
  RadioGroup, Radio, Stack, Checkbox, CheckboxGroup, SimpleGrid,
  Tag, TagLabel, TagCloseButton, Alert, AlertIcon, useToast, HStack,
} from '@chakra-ui/react'
import { cycleService } from '../../../../services/planning/cycleService'
import { describeError } from '../../../../utils/planning/describeError'

export function SettingsTab({ cycle, isLocked, onCycleUpdated }) {
  const toast = useToast()

  const [defaultCapacity, setDefaultCapacity] = useState(40)
  const [minTailRatio, setMinTailRatio] = useState(0.75)
  const [strategy, setStrategy] = useState('FILL_THEN_REBALANCE')
  const [workloadCredits, setWorkloadCredits] = useState(12)
  const [annexureAY, setAnnexureAY] = useState('')

  // Config fields
  const [singleSectionSuffix, setSingleSectionSuffix] = useState('NONE')
  const [allowTbdOnSubmit, setAllowTbdOnSubmit] = useState(true)
  const [demandYears, setDemandYears] = useState(['1', '2', '3', '4'])
  const [strengthFilters, setStrengthFilters] = useState([])
  const [newStrengthInput, setNewStrengthInput] = useState('')
  const [sufficiencyRule, setSufficiencyRule] = useState('WORKLOAD_BASED')

  const [isDirty, setIsDirty] = useState(false)
  const [isSaving, setIsSaving] = useState(false)

  // Initialize from cycle
  useEffect(() => {
    if (!cycle) return
    setDefaultCapacity(cycle.default_capacity ?? 40)
    setMinTailRatio(cycle.min_tail_ratio ?? 0.75)
    setStrategy(cycle.sectioning_strategy ?? 'FILL_THEN_REBALANCE')
    setWorkloadCredits(cycle.workload_credits_per_faculty ?? 12)
    setAnnexureAY(cycle.annexure_academic_year ?? '')

    const cfg = cycle.config ?? {}
    setSingleSectionSuffix(cfg.single_section_suffix ?? 'NONE')
    setAllowTbdOnSubmit(cfg.allow_tbd_on_submit ?? true)
    setDemandYears((cfg.demand_years ?? [1, 2, 3, 4]).map(String))
    setStrengthFilters(cfg.strength_filter?.active_values ?? ['REGULAR', 'ACTIVE'])
    setSufficiencyRule(cfg.sufficiency_rule ?? 'WORKLOAD_BASED')
    setIsDirty(false)
  }, [cycle])

  function markDirty() {
    setIsDirty(true)
  }

  function handleAddStrength(e) {
    if (e.key === 'Enter' && newStrengthInput.trim()) {
      e.preventDefault()
      const val = newStrengthInput.trim().toUpperCase()
      if (!strengthFilters.includes(val)) {
        setStrengthFilters([...strengthFilters, val])
        markDirty()
      }
      setNewStrengthInput('')
    }
  }

  function handleRemoveStrength(val) {
    setStrengthFilters(strengthFilters.filter((x) => x !== val))
    markDirty()
  }

  async function handleSave() {
    if (!cycle?.id) return
    setIsSaving(true)
    try {
      const payload = {
        default_capacity: Number(defaultCapacity),
        min_tail_ratio: Number(minTailRatio),
        sectioning_strategy: strategy,
        workload_credits_per_faculty: Number(workloadCredits),
        annexure_academic_year: annexureAY.trim(),
        config: {
          ...(cycle.config ?? {}),
          single_section_suffix: singleSectionSuffix,
          allow_tbd_on_submit: allowTbdOnSubmit,
          demand_years: demandYears.map(Number),
          strength_filter: { active_values: strengthFilters },
          attribute_mixed_rule: 'CORE_WINS',
          sufficiency_rule: sufficiencyRule,
        },
      }

      await cycleService.update(cycle.id, payload)
      toast({ status: 'success', title: 'Cycle settings saved', duration: 3000 })
      setIsDirty(false)
      onCycleUpdated?.()
    } catch (err) {
      const { title, description } = describeError(err)
      toast({ status: 'error', title, description, duration: 5000, isClosable: true })
    } finally {
      setIsSaving(false)
    }
  }

  function handleDiscard() {
    if (!cycle) return
    setDefaultCapacity(cycle.default_capacity ?? 40)
    setMinTailRatio(cycle.min_tail_ratio ?? 0.75)
    setStrategy(cycle.sectioning_strategy ?? 'FILL_THEN_REBALANCE')
    setWorkloadCredits(cycle.workload_credits_per_faculty ?? 12)
    setAnnexureAY(cycle.annexure_academic_year ?? '')

    const cfg = cycle.config ?? {}
    setSingleSectionSuffix(cfg.single_section_suffix ?? 'NONE')
    setAllowTbdOnSubmit(cfg.allow_tbd_on_submit ?? true)
    setDemandYears((cfg.demand_years ?? [1, 2, 3, 4]).map(String))
    setStrengthFilters(cfg.strength_filter?.active_values ?? ['REGULAR', 'ACTIVE'])
    setSufficiencyRule(cfg.sufficiency_rule ?? 'WORKLOAD_BASED')
    setIsDirty(false)
  }

  return (
    <Box bg="white" border="1px solid #E2E8F0" borderRadius="16px" p={6} shadow="xs">
      {isLocked && (
        <Alert status="info" borderRadius="12px" mb={4} fontSize="xs">
          <AlertIcon />
          This cycle is locked or baseline — settings cannot be changed.
        </Alert>
      )}

      <Alert status="warning" variant="subtle" borderRadius="12px" mb={5} fontSize="xs">
        <AlertIcon />
        Changing sectioning settings affects the <strong>next</strong> sectioning run only. Existing locked sections are untouched.
      </Alert>

      <SimpleGrid columns={{ base: 1, md: 2 }} spacing={6} mb={8}>
        {/* Sectioning Parameters */}
        <Box>
          <Text fontWeight="700" fontSize="sm" color="gray.800" mb={4}>
            Sectioning & Capacity Defaults
          </Text>

          <Stack spacing={4}>
            <FormControl isDisabled={isLocked}>
              <FormLabel fontSize="sm" fontWeight="600">Default Section Capacity</FormLabel>
              <NumberInput
                size="sm"
                min={1}
                max={1000}
                value={defaultCapacity}
                onChange={(_, v) => { setDefaultCapacity(v); markDirty() }}
                borderRadius="8px"
              >
                <NumberInputField borderRadius="8px" />
                <NumberInputStepper>
                  <NumberIncrementStepper />
                  <NumberDecrementStepper />
                </NumberInputStepper>
              </NumberInput>
              <FormHelperText fontSize="xs">Fallback capacity when no policy matches (1–1000)</FormHelperText>
            </FormControl>

            <FormControl isDisabled={isLocked}>
              <FormLabel fontSize="sm" fontWeight="600">
                Minimum Tail Ratio: {Number(minTailRatio).toFixed(2)}
              </FormLabel>
              <Flex gap={4} align="center">
                <Slider
                  min={0.10}
                  max={1.00}
                  step={0.05}
                  value={minTailRatio}
                  onChange={(v) => { setMinTailRatio(v); markDirty() }}
                  colorScheme="blue"
                  flex="1"
                >
                  <SliderTrack>
                    <SliderFilledTrack />
                  </SliderTrack>
                  <SliderThumb boxSize={4} />
                </Slider>
                <NumberInput
                  size="sm"
                  maxW="80px"
                  min={0.1}
                  max={1.0}
                  step={0.05}
                  value={minTailRatio}
                  onChange={(_, v) => { setMinTailRatio(v); markDirty() }}
                  borderRadius="8px"
                >
                  <NumberInputField borderRadius="8px" />
                </NumberInput>
              </Flex>
              <FormHelperText fontSize="xs">
                Smallest acceptable section size as fraction of capacity (e.g. 0.75 × 40 = 30)
              </FormHelperText>
            </FormControl>

            <FormControl isDisabled={isLocked}>
              <FormLabel fontSize="sm" fontWeight="600">Sectioning Strategy</FormLabel>
              <RadioGroup value={strategy} onChange={(v) => { setStrategy(v); markDirty() }} size="sm">
                <Stack spacing={2}>
                  <Box p={2.5} border="1px solid" borderColor={strategy === 'FILL_THEN_REBALANCE' ? 'blue.400' : 'gray.200'} borderRadius="8px">
                    <Radio value="FILL_THEN_REBALANCE">
                      <Text fontWeight="600" fontSize="xs">Fill then rebalance</Text>
                      <Text fontSize="11px" color="gray.500">
                        Full sections of the capacity, small tail merged smartly (e.g. 300 @ 40 → 40×6 + 30 + 30)
                      </Text>
                    </Radio>
                  </Box>
                  <Box p={2.5} border="1px solid" borderColor={strategy === 'EVEN' ? 'blue.400' : 'gray.200'} borderRadius="8px">
                    <Radio value="EVEN">
                      <Text fontWeight="600" fontSize="xs">Even sections</Text>
                      <Text fontSize="11px" color="gray.500">
                        Distribute students equally across all created sections
                      </Text>
                    </Radio>
                  </Box>
                </Stack>
              </RadioGroup>
            </FormControl>

            <FormControl isDisabled={isLocked}>
              <FormLabel fontSize="sm" fontWeight="600">Faculty Workload (credits/faculty)</FormLabel>
              <NumberInput
                size="sm"
                min={1}
                max={50}
                value={workloadCredits}
                onChange={(_, v) => { setWorkloadCredits(v); markDirty() }}
                borderRadius="8px"
              >
                <NumberInputField borderRadius="8px" />
                <NumberInputStepper>
                  <NumberIncrementStepper />
                  <NumberDecrementStepper />
                </NumberInputStepper>
              </NumberInput>
              <FormHelperText fontSize="xs">Used for sufficiency reports and load bar thresholds</FormHelperText>
            </FormControl>
          </Stack>
        </Box>

        {/* Workflow & Configuration Rules */}
        <Box>
          <Text fontWeight="700" fontSize="sm" color="gray.800" mb={4}>
            Workflow & Ledger Config
          </Text>

          <Stack spacing={4}>
            <FormControl isDisabled={isLocked}>
              <FormLabel fontSize="sm" fontWeight="600">Annexure Academic Year</FormLabel>
              <Input
                size="sm"
                value={annexureAY}
                onChange={(e) => { setAnnexureAY(e.target.value); markDirty() }}
                borderRadius="8px"
              />
              <FormHelperText fontSize="xs">Used to read Course Allocation student rows</FormHelperText>
            </FormControl>

            <FormControl isDisabled={isLocked}>
              <FormLabel fontSize="sm" fontWeight="600">Single Section ID Suffix</FormLabel>
              <RadioGroup value={singleSectionSuffix} onChange={(v) => { setSingleSectionSuffix(v); markDirty() }} size="sm">
                <Stack direction="row" spacing={4}>
                  <Radio value="NONE">NONE (e.g. &quot;UGSEM3&quot;)</Radio>
                  <Radio value="A">&apos;A&apos; suffix (e.g. &quot;UGSEM3A&quot;)</Radio>
                </Stack>
              </RadioGroup>
            </FormControl>

            <FormControl display="flex" alignItems="center" isDisabled={isLocked}>
              <Box flex="1">
                <FormLabel fontSize="sm" fontWeight="600" mb={0}>Allow TBD on Plan Submission</FormLabel>
                <FormHelperText fontSize="xs">If enabled, HODs can submit plans with TBD primary faculty</FormHelperText>
              </Box>
              <Switch
                isChecked={allowTbdOnSubmit}
                onChange={(e) => { setAllowTbdOnSubmit(e.target.checked); markDirty() }}
                colorScheme="blue"
              />
            </FormControl>

            <FormControl isDisabled={isLocked}>
              <FormLabel fontSize="sm" fontWeight="600">Demand Target Years</FormLabel>
              <CheckboxGroup value={demandYears} onChange={(v) => { setDemandYears(v); markDirty() }}>
                <HStack spacing={4}>
                  <Checkbox value="1" size="sm">Year 1</Checkbox>
                  <Checkbox value="2" size="sm">Year 2</Checkbox>
                  <Checkbox value="3" size="sm">Year 3</Checkbox>
                  <Checkbox value="4" size="sm">Year 4</Checkbox>
                </HStack>
              </CheckboxGroup>
            </FormControl>

            <FormControl isDisabled={isLocked}>
              <FormLabel fontSize="sm" fontWeight="600">Student Strength Filter Values</FormLabel>
              <Flex wrap="wrap" gap={1} mb={2}>
                {strengthFilters.map((val) => (
                  <Tag key={val} size="sm" colorScheme="blue" borderRadius="full">
                    <TagLabel fontSize="xs">{val}</TagLabel>
                    {!isLocked && <TagCloseButton onClick={() => handleRemoveStrength(val)} />}
                  </Tag>
                ))}
              </Flex>
              {!isLocked && (
                <Input
                  size="xs"
                  placeholder="Type status and press Enter to add..."
                  value={newStrengthInput}
                  onChange={(e) => setNewStrengthInput(e.target.value)}
                  onKeyDown={handleAddStrength}
                  borderRadius="6px"
                />
              )}
            </FormControl>

            <FormControl isDisabled>
              <FormLabel fontSize="sm" fontWeight="600">Attribute Mixed Rule</FormLabel>
              <Input size="sm" value="CORE_WINS" isReadOnly borderRadius="8px" />
              <FormHelperText fontSize="xs">Fixed policy for conflicting student major/minor attributes</FormHelperText>
            </FormControl>
          </Stack>
        </Box>
      </SimpleGrid>

      {/* Sticky footer for saving */}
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
            You have unsaved changes to cycle settings.
          </Text>
          <HStack spacing={2}>
            <Button size="sm" variant="ghost" onClick={handleDiscard} isDisabled={isSaving}>
              Discard
            </Button>
            <Button size="sm" colorScheme="blue" onClick={handleSave} isLoading={isSaving} borderRadius="8px">
              Save Changes
            </Button>
          </HStack>
        </Flex>
      )}
    </Box>
  )
}
