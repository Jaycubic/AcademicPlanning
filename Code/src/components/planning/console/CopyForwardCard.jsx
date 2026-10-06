// src/components/planning/console/CopyForwardCard.jsx
import { useState } from 'react'
import {
  Box, Flex, Text, Button, Alert, AlertIcon, SimpleGrid,
  Accordion, AccordionItem, AccordionButton, AccordionPanel, AccordionIcon,
  Badge, Icon, useDisclosure,
} from '@chakra-ui/react'
import {
  DocumentDuplicateIcon, PlusCircleIcon, ArrowPathIcon, ExclamationTriangleIcon,
} from '@heroicons/react/24/outline'
import { StatTile } from '../StatTile'
import { JobProgress } from '../JobProgress'
import { CopyForwardModal } from './CopyForwardModal'
import { usePlanningJob } from '../../../hooks/planning/usePlanningJob'

export function CopyForwardCard({
  cycle,
  cycles = [],
  isLocked,
  onCopyForwardDone,
}) {
  const modal = useDisclosure()
  const [copyResult, setCopyResult] = useState(null)

  const { startJob, jobId, status, progress, error, isRunning } = usePlanningJob({
    onDone: (result) => {
      setCopyResult(result?.data ?? result)
      onCopyForwardDone?.()
    },
  })

  const counts = copyResult?.counts ?? copyResult?.meta?.counts ?? {}
  const collisions = copyResult?.collisions ?? []
  const warnings = copyResult?.warnings ?? []

  return (
    <Box bg="white" border="1px solid #E2E8F0" borderRadius="16px" p={5} shadow="xs">
      <Flex justify="space-between" align={{ base: 'flex-start', md: 'center' }} direction={{ base: 'column', md: 'row' }} gap={3} mb={3}>
        <Flex align="center" gap={3}>
          <Box
            w={7} h={7} borderRadius="full"
            bg={copyResult ? 'green.100' : 'blue.50'}
            color={copyResult ? 'green.600' : 'blue.600'}
            display="flex" alignItems="center" justifyContent="center" fontWeight="bold" fontSize="xs"
          >
            3
          </Box>
          <Box>
            <Flex align="center" gap={2}>
              <Text fontWeight="700" fontSize="md" color="gray.800">Copy Forward</Text>
              {copyResult && (
                <Badge colorScheme="green" variant="subtle" fontSize="10px">
                  COPIED
                </Badge>
              )}
            </Flex>
            <Text fontSize="xs" color="gray.500">
              Copy sections and offerings from a prior cycle or Foundation Core Planning.
            </Text>
          </Box>
        </Flex>

        <Button
          size="sm"
          colorScheme="blue"
          onClick={modal.onOpen}
          isDisabled={isLocked || !cycle?.id}
          borderRadius="8px"
        >
          {copyResult ? 'Open Copy Forward Again' : 'Open Copy Forward'}
        </Button>
      </Flex>

      {/* Job Progress */}
      {jobId && (
        <Box mb={4}>
          <JobProgress
            jobId={jobId}
            jobType="Copy Forward Job"
            progress={progress}
            status={status}
            error={error}
          />
        </Box>
      )}

      {/* Result Stat Tiles */}
      {copyResult && (
        <SimpleGrid columns={{ base: 1, sm: 4 }} spacing={3} mb={4}>
          <StatTile
            icon={PlusCircleIcon}
            accent="green"
            title="Offerings Created"
            value={counts.offerings_created ?? counts.offerings ?? 0}
            caption="New offerings added"
          />
          <StatTile
            icon={ArrowPathIcon}
            accent="blue"
            title="Offerings Updated"
            value={counts.offerings_updated ?? 0}
            caption="Matched existing demand"
          />
          <StatTile
            icon={DocumentDuplicateIcon}
            accent="purple"
            title="Sections Created"
            value={counts.sections_created ?? counts.sections ?? 0}
            caption="Carried-forward sections"
          />
          <StatTile
            icon={ExclamationTriangleIcon}
            accent="orange"
            title="Skipped / Collisions"
            value={(counts.skipped ?? 0) + collisions.length}
            caption="Collided or preserved"
          />
        </SimpleGrid>
      )}

      {/* Collisions / Inactive Faculty Warnings */}
      {(collisions.length > 0 || warnings.length > 0) && (
        <Accordion allowToggle>
          <AccordionItem border="1px solid #FED7AA" borderRadius="12px" bg="orange.50">
            <h2>
              <AccordionButton py={2} px={3}>
                <Flex flex="1" align="center" gap={2}>
                  <Icon as={ExclamationTriangleIcon} boxSize={4} color="orange.600" />
                  <Text fontSize="xs" fontWeight="600" color="orange.800">
                    Copy Forward Notices ({collisions.length + warnings.length})
                  </Text>
                </Flex>
                <AccordionIcon color="orange.600" />
              </AccordionButton>
            </h2>
            <AccordionPanel pb={3} pt={1} px={3} fontSize="xs">
              {collisions.map((c, idx) => (
                <Flex key={`col-${idx}`} gap={2} py={1} borderBottom="1px solid #FEEBC8" align="flex-start">
                  <Badge colorScheme="red" fontSize="9px" flexShrink={0}>COLLISION</Badge>
                  <Text color="gray.700">
                    <strong>{c.section_id || c.course_code}:</strong> {c.reason || 'Existing section collision skipped'}
                  </Text>
                </Flex>
              ))}
              {warnings.map((w, idx) => (
                <Flex key={`warn-${idx}`} gap={2} py={1} borderBottom="1px solid #FEEBC8" align="flex-start">
                  <Badge colorScheme="orange" fontSize="9px" flexShrink={0}>{w.code || 'NOTICE'}</Badge>
                  <Text color="gray.700">{w.message}</Text>
                </Flex>
              ))}
            </AccordionPanel>
          </AccordionItem>
        </Accordion>
      )}

      <CopyForwardModal
        isOpen={modal.isOpen}
        onClose={modal.onClose}
        cycle={cycle}
        cycles={cycles}
        onSubmitJob={(jId) => startJob(jId)}
      />
    </Box>
  )
}
