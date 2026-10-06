// src/components/planning/console/SectioningCard.jsx
import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Box, Flex, Text, Button, Alert, AlertIcon, AlertTitle, AlertDescription,
  RadioGroup, Radio, Stack, Menu, MenuButton, MenuList, MenuItem,
  Checkbox, Tag, TagLabel, TagCloseButton, useToast, Icon, Badge,
} from '@chakra-ui/react'
import { ChevronDownIcon, ExclamationTriangleIcon, PlayIcon, EyeIcon } from '@heroicons/react/24/outline'
import { SectioningPreviewTable } from './SectioningPreviewTable'
import { ConfirmDialog } from '../ConfirmDialog'
import { JobProgress } from '../JobProgress'
import { usePlanningJob } from '../../../hooks/planning/usePlanningJob'
import { pipelineService } from '../../../services/planning/pipelineService'
import { gridService } from '../../../services/planning/gridService'
import { describeError } from '../../../utils/planning/describeError'

export function SectioningCard({
  cycleId,
  isLocked,
  onNavigateToTab,
  onSectioningDone,
}) {
  const navigate = useNavigate()
  const toast = useToast()

  const [mode, setMode] = useState('FILL_MISSING') // or 'REGENERATE_UNLOCKED'
  const [scopeType, setScopeType] = useState('ALL') // or 'BATCHES'
  const [selectedBatches, setSelectedBatches] = useState([])
  const [availableBatches, setAvailableBatches] = useState([])

  const [isPreviewing, setIsPreviewing] = useState(false)
  const [previewData, setPreviewData] = useState(null)
  const [previewInputs, setPreviewInputs] = useState(null)
  const [engineDown, setEngineDown] = useState(false)
  const [showApplyConfirm, setShowApplyConfirm] = useState(false)

  // Load batches for cycle
  useEffect(() => {
    if (!cycleId) return
    let mounted = true
    async function loadBatches() {
      try {
        const res = await gridService.unique(cycleId, 'batch')
        if (mounted) {
          const list = res?.data ?? res ?? []
          setAvailableBatches(list)
        }
      } catch {
        // ignore
      }
    }
    loadBatches()
    return () => { mounted = false }
  }, [cycleId])

  function toggleBatch(b) {
    if (selectedBatches.includes(b)) {
      setSelectedBatches(selectedBatches.filter((x) => x !== b))
    } else {
      setSelectedBatches([...selectedBatches, b])
    }
  }

  // Current input signature
  const currentSignature = JSON.stringify({ mode, scopeType, selectedBatches: [...selectedBatches].sort() })
  const isPreviewValid = previewInputs === currentSignature && previewData !== null

  async function handlePreview() {
    if (!cycleId) return
    setIsPreviewing(true)
    setEngineDown(false)
    try {
      const payload = {
        mode,
        batches: scopeType === 'BATCHES' ? selectedBatches : undefined,
      }
      const res = await pipelineService.previewSectioning(cycleId, payload)
      const data = res?.data ?? res
      setPreviewData(data)
      setPreviewInputs(currentSignature)
    } catch (err) {
      if (err?.code === 'ENGINE_DOWN' || err?.status === 502) {
        setEngineDown(true)
      } else {
        const { title, description } = describeError(err)
        toast({ status: 'error', title, description, duration: 5000, isClosable: true })
      }
    } finally {
      setIsPreviewing(false)
    }
  }

  const { startJob, jobId, status, progress, error, isRunning } = usePlanningJob({
    onDone: () => {
      toast({
        status: 'success',
        title: 'Sectioning completed',
        description: 'New sections generated and saved.',
        duration: 5000,
        isClosable: true,
      })
      onSectioningDone?.()
    },
  })

  async function handleApply() {
    if (!cycleId) return
    setShowApplyConfirm(false)
    try {
      const payload = {
        mode,
        batches: scopeType === 'BATCHES' ? selectedBatches : undefined,
      }
      const res = await pipelineService.generateSections(cycleId, payload)
      const jId = res?.data?.job_id ?? res?.job_id
      if (jId) {
        startJob(jId)
      } else {
        onSectioningDone?.()
      }
    } catch (err) {
      if (err?.code === 'ENGINE_DOWN' || err?.status === 502) {
        setEngineDown(true)
      } else {
        const { title, description } = describeError(err)
        toast({ status: 'error', title, description, duration: 5000, isClosable: true })
      }
    }
  }

  const summary = previewData?.summary ?? {}
  const previewRows = previewData?.offerings ?? previewData?.sections ?? []
  const warnings = previewData?.warnings ?? []
  const noRuleWarnings = warnings.filter((w) => w.code === 'NO_SECTION_ID_RULE')
  const otherWarnings = warnings.filter((w) => w.code !== 'NO_SECTION_ID_RULE')

  return (
    <Box bg="white" border="1px solid #E2E8F0" borderRadius="16px" p={5} shadow="xs">
      <Flex justify="space-between" align={{ base: 'flex-start', md: 'center' }} direction={{ base: 'column', md: 'row' }} gap={3} mb={3}>
        <Flex align="center" gap={3}>
          <Box
            w={7} h={7} borderRadius="full"
            bg={previewData ? 'green.100' : 'blue.50'}
            color={previewData ? 'green.600' : 'blue.600'}
            display="flex" alignItems="center" justifyContent="center" fontWeight="bold" fontSize="xs"
          >
            4
          </Box>
          <Box>
            <Flex align="center" gap={2}>
              <Text fontWeight="700" fontSize="md" color="gray.800">Rust Sectioning Engine</Text>
              {previewData && (
                <Badge colorScheme="blue" variant="subtle" fontSize="10px">
                  PREVIEW READY
                </Badge>
              )}
            </Flex>
            <Text fontSize="xs" color="gray.500">
              Run the mathematical sectioning engine to generate balanced section sizes and IDs.
            </Text>
          </Box>
        </Flex>

        <Flex gap={2} flexWrap="wrap">
          <Button
            size="sm"
            variant="outline"
            colorScheme="blue"
            leftIcon={<Icon as={EyeIcon} boxSize={4} />}
            onClick={handlePreview}
            isLoading={isPreviewing}
            isDisabled={isLocked || !cycleId}
            borderRadius="8px"
          >
            Preview Sectioning
          </Button>

          <Button
            size="sm"
            colorScheme="blue"
            leftIcon={<Icon as={PlayIcon} boxSize={4} />}
            onClick={() => setShowApplyConfirm(true)}
            isLoading={isRunning}
            isDisabled={!isPreviewValid || isLocked || engineDown}
            borderRadius="8px"
          >
            Apply Sections
          </Button>
        </Flex>
      </Flex>

      {/* Engine Down Banner */}
      {engineDown && (
        <Alert status="error" borderRadius="12px" mb={3} fontSize="xs">
          <AlertIcon />
          <Box flex="1">
            <AlertTitle fontWeight="600">Sectioning Engine Offline</AlertTitle>
            <AlertDescription>The Rust sectioning service is currently unreachable.</AlertDescription>
          </Box>
          <Button size="xs" colorScheme="red" variant="outline" onClick={handlePreview}>
            Retry
          </Button>
        </Alert>
      )}

      {/* Controls */}
      <Flex direction={{ base: 'column', md: 'row' }} gap={6} mb={4} p={3} bg="gray.50" borderRadius="12px">
        <Box>
          <Text fontSize="xs" fontWeight="700" color="gray.700" mb={1.5}>Mode:</Text>
          <RadioGroup value={mode} onChange={setMode} size="sm">
            <Stack direction="row" spacing={4}>
              <Radio value="FILL_MISSING">Fill missing sections only</Radio>
              <Radio value="REGENERATE_UNLOCKED">Regenerate unlocked sections</Radio>
            </Stack>
          </RadioGroup>
        </Box>

        <Box>
          <Text fontSize="xs" fontWeight="700" color="gray.700" mb={1.5}>Scope:</Text>
          <RadioGroup value={scopeType} onChange={setScopeType} size="sm">
            <Stack direction="row" spacing={4}>
              <Radio value="ALL">All demand offerings</Radio>
              <Radio value="BATCHES">Selected batches</Radio>
            </Stack>
          </RadioGroup>
        </Box>

        {scopeType === 'BATCHES' && (
          <Box flex="1">
            <Text fontSize="xs" fontWeight="700" color="gray.700" mb={1.5}>Batches:</Text>
            <Menu closeOnSelect={false}>
              <MenuButton as={Button} size="xs" variant="outline" rightIcon={<ChevronDownIcon />} bg="white" borderRadius="6px">
                {selectedBatches.length === 0 ? 'Pick batches...' : `${selectedBatches.length} batch(es)`}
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
              <Flex wrap="wrap" gap={1} mt={1.5}>
                {selectedBatches.map((b) => (
                  <Tag key={b} size="sm" borderRadius="full" variant="subtle" colorScheme="blue">
                    <TagLabel fontSize="xs">{b}</TagLabel>
                    <TagCloseButton onClick={() => toggleBatch(b)} />
                  </Tag>
                ))}
              </Flex>
            )}
          </Box>
        )}
      </Flex>

      {/* Invalidate notice if inputs changed */}
      {previewData && !isPreviewValid && (
        <Alert status="warning" variant="subtle" borderRadius="12px" fontSize="xs" mb={3}>
          <AlertIcon />
          Settings changed. Click &quot;Preview Sectioning&quot; to refresh the preview before applying.
        </Alert>
      )}

      {/* Warnings */}
      {noRuleWarnings.length > 0 && (
        <Alert status="error" borderRadius="12px" mb={3} fontSize="xs" alignItems="center">
          <AlertIcon />
          <Box flex="1">
            <AlertTitle fontWeight="600">Missing Section ID Rules ({noRuleWarnings.length})</AlertTitle>
            <AlertDescription>
              Some offerings do not match any Section ID rule pattern. Section IDs will default to bare codes.
            </AlertDescription>
          </Box>
          <Button
            size="xs"
            colorScheme="red"
            variant="solid"
            onClick={() => onNavigateToTab?.('section-id-rules')}
          >
            Section ID Rules tab
          </Button>
        </Alert>
      )}

      {/* Job Progress */}
      {jobId && (
        <Box mb={4}>
          <JobProgress
            jobId={jobId}
            jobType="Generating Sections"
            progress={progress}
            status={status}
            error={error}
          />
        </Box>
      )}

      {/* Preview Table */}
      {previewData && (
        <SectioningPreviewTable previewRows={previewRows} summary={summary} />
      )}

      {/* Confirm Apply Dialog */}
      <ConfirmDialog
        isOpen={showApplyConfirm}
        onClose={() => setShowApplyConfirm(false)}
        onConfirm={handleApply}
        title="Apply Sectioning Plan"
        body={`This will create ${summary.sections_created ?? 0}, update ${summary.sections_updated ?? 0}, and cancel ${summary.sections_cancelled ?? 0} sections. Locked and manual sections are preserved.`}
        confirmLabel="Apply Plan"
        tone="primary"
      />
    </Box>
  )
}
