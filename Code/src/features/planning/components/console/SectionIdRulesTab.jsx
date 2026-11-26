// src/components/planning/console/SectionIdRulesTab.jsx
import { useState, useEffect } from 'react'
import { Link as RouterLink } from 'react-router-dom'
import {
  Box, Flex, Text, Button, Table, Thead, Tbody, Tr, Th, Td,
  Input, Select, Switch, IconButton, Badge, SimpleGrid,
  Alert, AlertIcon, HStack, useToast, FormControl, FormLabel,
  Card, CardHeader, CardBody, Icon,
} from '@chakra-ui/react'
import {
  ArrowUpIcon, ArrowDownIcon, PlusIcon, TrashIcon, ArrowTopRightOnSquareIcon,
} from '@heroicons/react/24/outline'
import { cycleService } from '../../../../services/planning/cycleService'
import { previewSectionId } from '../../../../utils/planning/sectionIdPreview'
import { describeError } from '../../../../utils/planning/describeError'

export function SectionIdRulesTab() {
  const toast = useToast()

  const [rules, setRules] = useState([])
  const [isLoading, setIsLoading] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [isDirty, setIsDirty] = useState(false)
  const [regexErrors, setRegexErrors] = useState({})

  // Tester state
  const [testBatch, setTestBatch] = useState('UG2027')
  const [testSemester, setTestSemester] = useState(3)
  const [testUnitCode, setTestUnitCode] = useState('UGSEM')
  const [testLetters, setTestLetters] = useState('A')
  const [testTotalSections, setTestTotalSections] = useState(4)

  useEffect(() => {
    let mounted = true
    async function loadRules() {
      setIsLoading(true)
      try {
        const res = await cycleService.getRules()
        if (mounted) {
          const list = res?.data ?? res ?? []
          setRules(list.sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0)))
          setIsDirty(false)
        }
      } catch (err) {
        console.error('Failed to load rules', err)
      } finally {
        if (mounted) setIsLoading(false)
      }
    }
    loadRules()
    return () => { mounted = false }
  }, [])

  function validateRegex(pattern) {
    if (!pattern) return true
    try {
      new RegExp(pattern)
      return true
    } catch {
      return false
    }
  }

  function handleRuleChange(idx, field, value) {
    const updated = [...rules]
    updated[idx] = { ...updated[idx], [field]: value }
    setRules(updated)
    setIsDirty(true)

    if (field === 'batch_regex' || field === 'unit_regex') {
      const isValid = validateRegex(value)
      setRegexErrors((prev) => ({
        ...prev,
        [`${idx}-${field}`]: isValid ? null : 'Invalid regex',
      }))
    }
  }

  function handleMove(idx, dir) {
    const targetIdx = idx + dir
    if (targetIdx < 0 || targetIdx >= rules.length) return
    const reordered = [...rules]
    const [moved] = reordered.splice(idx, 1)
    reordered.splice(targetIdx, 0, moved)
    // Reassign priorities by 10s
    const withPriorities = reordered.map((r, i) => ({ ...r, priority: (i + 1) * 10 }))
    setRules(withPriorities)
    setIsDirty(true)
  }

  function handleAddRule() {
    const nextPriority = (rules.length + 1) * 10
    setRules([
      ...rules,
      {
        priority: nextPriority,
        batch_regex: '.*',
        unit_regex: '.*',
        program_prefix: '',
        unit_token: 'BATCH',
        number_mode: 'SEQUENTIAL',
        fixed_number: '',
        enabled: true,
        notes: '',
      },
    ])
    setIsDirty(true)
  }

  function handleDeleteRule(idx) {
    const updated = rules.filter((_, i) => i !== idx)
    const withPriorities = updated.map((r, i) => ({ ...r, priority: (i + 1) * 10 }))
    setRules(withPriorities)
    setIsDirty(true)
  }

  async function handleSave() {
    // Check regex errors
    for (const [key, err] of Object.entries(regexErrors)) {
      if (err) {
        toast({ status: 'error', title: 'Please fix invalid regular expressions before saving', duration: 4000 })
        return
      }
    }

    setIsSaving(true)
    try {
      await cycleService.putRules(rules)
      toast({ status: 'success', title: 'Section ID rules saved successfully', duration: 3000 })
      setIsDirty(false)
    } catch (err) {
      const { title, description } = describeError(err)
      toast({ status: 'error', title, description, duration: 5000, isClosable: true })
    } finally {
      setIsSaving(false)
    }
  }

  // Calculate live preview from tester
  const { id: previewId, matchedRule } = previewSectionId(rules, {
    batch: testBatch,
    semesterNo: Number(testSemester),
    letters: testLetters,
    totalSections: Number(testTotalSections),
    unitCode: testUnitCode,
  })

  return (
    <Box bg="white" border="1px solid #E2E8F0" borderRadius="16px" p={6} shadow="xs">
      <Flex justify="space-between" align="center" mb={4} flexWrap="wrap" gap={3}>
        <Box>
          <Text fontWeight="700" fontSize="md" color="gray.800">Section ID Rules</Text>
          <Text fontSize="xs" color="gray.500">
            Ordered rules defining how section identifier strings are generated (e.g. UGSEM3A).
          </Text>
        </Box>

        <HStack spacing={2}>
          <Button
            as={RouterLink}
            to="/academic-cluster"
            size="xs"
            variant="outline"
            rightIcon={<Icon as={ArrowTopRightOnSquareIcon} boxSize={3} />}
          >
            Manage Section Codes in Academic Cluster
          </Button>

          <Button
            size="sm"
            colorScheme="blue"
            leftIcon={<Icon as={PlusIcon} boxSize={4} />}
            onClick={handleAddRule}
            borderRadius="8px"
          >
            Add Rule
          </Button>
        </HStack>
      </Flex>

      {/* Rules Table */}
      <Box border="1px solid #E2E8F0" borderRadius="12px" overflowX="auto" mb={6}>
        <Table size="sm" variant="simple">
          <Thead bg="gray.50">
            <Tr>
              <Th fontSize="10px" width="70px">Priority</Th>
              <Th fontSize="10px">Batch Regex</Th>
              <Th fontSize="10px">Unit Regex</Th>
              <Th fontSize="10px">Prefix</Th>
              <Th fontSize="10px">Unit Token</Th>
              <Th fontSize="10px">Number Mode</Th>
              <Th fontSize="10px">Fixed #</Th>
              <Th fontSize="10px" textAlign="center">Enabled</Th>
              <Th fontSize="10px">Notes</Th>
              <Th fontSize="10px" width="40px"></Th>
            </Tr>
          </Thead>
          <Tbody>
            {rules.map((rule, idx) => {
              const isMatched = matchedRule === rule
              const bError = regexErrors[`${idx}-batch_regex`]
              const uError = regexErrors[`${idx}-unit_regex`]

              return (
                <Tr
                  key={idx}
                  bg={isMatched ? 'blue.50' : undefined}
                  borderLeft={isMatched ? '3px solid #3182CE' : undefined}
                  fontSize="xs"
                >
                  <Td>
                    <Flex align="center" gap={1}>
                      <Text fontWeight="bold" fontSize="xs" color="gray.500">{rule.priority}</Text>
                      <IconButton
                        size="xs"
                        icon={<Icon as={ArrowUpIcon} boxSize={2.5} />}
                        variant="ghost"
                        isDisabled={idx === 0}
                        onClick={() => handleMove(idx, -1)}
                        aria-label="Move up"
                      />
                      <IconButton
                        size="xs"
                        icon={<Icon as={ArrowDownIcon} boxSize={2.5} />}
                        variant="ghost"
                        isDisabled={idx === rules.length - 1}
                        onClick={() => handleMove(idx, 1)}
                        aria-label="Move down"
                      />
                    </Flex>
                  </Td>
                  <Td minW="130px">
                    <Input
                      size="xs"
                      fontFamily="mono"
                      value={rule.batch_regex || ''}
                      onChange={(e) => handleRuleChange(idx, 'batch_regex', e.target.value)}
                      isInvalid={!!bError}
                      borderRadius="6px"
                    />
                    {bError && <Text fontSize="9px" color="red.500">{bError}</Text>}
                  </Td>
                  <Td minW="130px">
                    <Input
                      size="xs"
                      fontFamily="mono"
                      value={rule.unit_regex || ''}
                      onChange={(e) => handleRuleChange(idx, 'unit_regex', e.target.value)}
                      isInvalid={!!uError}
                      borderRadius="6px"
                    />
                    {uError && <Text fontSize="9px" color="red.500">{uError}</Text>}
                  </Td>
                  <Td minW="80px">
                    <Input
                      size="xs"
                      value={rule.program_prefix || ''}
                      onChange={(e) => handleRuleChange(idx, 'program_prefix', e.target.value)}
                      borderRadius="6px"
                    />
                  </Td>
                  <Td minW="120px">
                    <Select
                      size="xs"
                      value={rule.unit_token || 'BATCH'}
                      onChange={(e) => handleRuleChange(idx, 'unit_token', e.target.value)}
                      borderRadius="6px"
                    >
                      <option value="BATCH">BATCH</option>
                      <option value="UNIT_CODE">UNIT_CODE</option>
                      <option value="CUSTOM">CUSTOM</option>
                    </Select>
                  </Td>
                  <Td minW="120px">
                    <Select
                      size="xs"
                      value={rule.number_mode || 'SEQUENTIAL'}
                      onChange={(e) => handleRuleChange(idx, 'number_mode', e.target.value)}
                      borderRadius="6px"
                    >
                      <option value="SEQUENTIAL">SEQUENTIAL</option>
                      <option value="FIXED">FIXED</option>
                    </Select>
                  </Td>
                  <Td minW="70px">
                    <Input
                      size="xs"
                      value={rule.fixed_number || ''}
                      onChange={(e) => handleRuleChange(idx, 'fixed_number', e.target.value)}
                      isDisabled={rule.number_mode !== 'FIXED'}
                      borderRadius="6px"
                    />
                  </Td>
                  <Td textAlign="center">
                    <Switch
                      size="sm"
                      isChecked={rule.enabled}
                      onChange={(e) => handleRuleChange(idx, 'enabled', e.target.checked)}
                      colorScheme="blue"
                    />
                  </Td>
                  <Td minW="130px">
                    <Input
                      size="xs"
                      value={rule.notes || ''}
                      onChange={(e) => handleRuleChange(idx, 'notes', e.target.value)}
                      placeholder="Notes"
                      borderRadius="6px"
                    />
                  </Td>
                  <Td>
                    <IconButton
                      size="xs"
                      icon={<Icon as={TrashIcon} boxSize={3.5} />}
                      colorScheme="red"
                      variant="ghost"
                      onClick={() => handleDeleteRule(idx)}
                      aria-label="Delete rule"
                    />
                  </Td>
                </Tr>
              )
            })}
          </Tbody>
        </Table>
      </Box>

      {/* Tester Card */}
      <Card variant="outline" borderRadius="12px" bg="gray.50" mb={6}>
        <CardHeader py={3} px={4}>
          <Text fontWeight="700" fontSize="sm" color="gray.800">Interactive Section ID Rule Tester</Text>
          <Text fontSize="xs" color="gray.500">Test what Section ID would be computed for given parameters</Text>
        </CardHeader>
        <CardBody pt={0} px={4} pb={4}>
          <SimpleGrid columns={{ base: 2, sm: 5 }} spacing={3} mb={3}>
            <FormControl>
              <FormLabel fontSize="xs" fontWeight="600">Batch</FormLabel>
              <Input
                size="xs"
                value={testBatch}
                onChange={(e) => setTestBatch(e.target.value)}
                bg="white"
                borderRadius="6px"
              />
            </FormControl>
            <FormControl>
              <FormLabel fontSize="xs" fontWeight="600">Semester</FormLabel>
              <Input
                size="xs"
                type="number"
                value={testSemester}
                onChange={(e) => setTestSemester(e.target.value)}
                bg="white"
                borderRadius="6px"
              />
            </FormControl>
            <FormControl>
              <FormLabel fontSize="xs" fontWeight="600">Unit Code</FormLabel>
              <Input
                size="xs"
                value={testUnitCode}
                onChange={(e) => setTestUnitCode(e.target.value)}
                bg="white"
                borderRadius="6px"
              />
            </FormControl>
            <FormControl>
              <FormLabel fontSize="xs" fontWeight="600">Letters</FormLabel>
              <Input
                size="xs"
                value={testLetters}
                onChange={(e) => setTestLetters(e.target.value)}
                bg="white"
                borderRadius="6px"
              />
            </FormControl>
            <FormControl>
              <FormLabel fontSize="xs" fontWeight="600">Total Sections</FormLabel>
              <Input
                size="xs"
                type="number"
                value={testTotalSections}
                onChange={(e) => setTestTotalSections(e.target.value)}
                bg="white"
                borderRadius="6px"
              />
            </FormControl>
          </SimpleGrid>

          <Flex
            p={3}
            bg="white"
            borderRadius="8px"
            border="1px solid #CBD5E1"
            align="center"
            justify="space-between"
            flexWrap="wrap"
            gap={2}
          >
            <HStack spacing={3}>
              <Text fontSize="xs" fontWeight="600" color="gray.600">Computed Section ID:</Text>
              <Badge colorScheme="blue" fontSize="sm" px={3} py={1} borderRadius="6px" fontFamily="mono">
                {previewId || 'NO_MATCH'}
              </Badge>
            </HStack>

            <HStack spacing={2} fontSize="xs">
              <Text color="gray.500">Matched Rule:</Text>
              {matchedRule ? (
                <Badge colorScheme="green" variant="subtle">
                  Priority {matchedRule.priority} ({matchedRule.program_prefix || 'No prefix'})
                </Badge>
              ) : (
                <Badge colorScheme="red" variant="subtle">None</Badge>
              )}
            </HStack>
          </Flex>
        </CardBody>
      </Card>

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
            Unsaved changes to section ID rules.
          </Text>
          <Button
            size="sm"
            colorScheme="blue"
            onClick={handleSave}
            isLoading={isSaving}
            borderRadius="8px"
          >
            Save Rules
          </Button>
        </Flex>
      )}
    </Box>
  )
}
