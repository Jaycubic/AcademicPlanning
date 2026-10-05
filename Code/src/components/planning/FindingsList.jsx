// src/components/planning/FindingsList.jsx
import {
  Box, Flex, Text, Badge, Button, Icon,
  Accordion, AccordionItem, AccordionButton, AccordionPanel, AccordionIcon,
  Select, VStack, HStack,
} from '@chakra-ui/react'
import { useState, useMemo } from 'react'
import { SEVERITY_COLORS, FINDING_RULE_TITLES } from './tokens'
import { ExclamationTriangleIcon, XCircleIcon, InformationCircleIcon } from '@heroicons/react/24/outline'

const SEVERITY_ICONS = {
  ERROR: XCircleIcon,
  WARN: ExclamationTriangleIcon,
  INFO: InformationCircleIcon,
}

/**
 * Groups and displays validation findings.
 * Props: { findings, groupBy='rule', onNavigate(finding) }
 */
export function FindingsList({ findings = [], groupBy = 'rule', onNavigate }) {
  const [severityFilter, setSeverityFilter] = useState('ALL')
  const safeFindings = Array.isArray(findings) ? findings : (findings?.findings || [])

  const filtered = useMemo(
    () =>
      severityFilter === 'ALL'
        ? safeFindings
        : safeFindings.filter((f) => f.severity === severityFilter),
    [safeFindings, severityFilter]
  )

  // Group by rule
  const groups = useMemo(() => {
    const map = new Map()
    for (const f of filtered) {
      const key = groupBy === 'rule' ? (f.rule ?? 'OTHER') : (f.batch ?? 'OTHER')
      if (!map.has(key)) map.set(key, [])
      map.get(key).push(f)
    }
    // Sort ERRORs first
    return [...map.entries()].sort(([, a], [, b]) => {
      const aHasErr = a.some((f) => f.severity === 'ERROR')
      const bHasErr = b.some((f) => f.severity === 'ERROR')
      if (aHasErr && !bHasErr) return -1
      if (!aHasErr && bHasErr) return 1
      return 0
    })
  }, [filtered, groupBy])

  const errorCount = safeFindings.filter((f) => f.severity === 'ERROR').length
  const warnCount = safeFindings.filter((f) => f.severity === 'WARN').length

  return (
    <Box>
      <Flex align="center" justify="space-between" mb={3} wrap="wrap" gap={2}>
        <HStack spacing={2}>
          {errorCount > 0 && (
            <Badge colorScheme="red" variant="subtle" px={2} borderRadius="full">
              {errorCount} ERROR{errorCount !== 1 ? 'S' : ''}
            </Badge>
          )}
          {warnCount > 0 && (
            <Badge colorScheme="orange" variant="subtle" px={2} borderRadius="full">
              {warnCount} WARN{warnCount !== 1 ? 'S' : ''}
            </Badge>
          )}
        </HStack>
        <Select
          size="xs"
          value={severityFilter}
          onChange={(e) => setSeverityFilter(e.target.value)}
          w="120px"
          borderRadius="8px"
        >
          <option value="ALL">All</option>
          <option value="ERROR">ERROR</option>
          <option value="WARN">WARN</option>
        </Select>
      </Flex>

      {groups.length === 0 && (
        <Text fontSize="sm" color="gray.500" textAlign="center" py={4}>
          No findings
        </Text>
      )}

      <Accordion allowMultiple defaultIndex={groups.map((_, i) => i)}>
        {groups.map(([ruleKey, items]) => {
          const title = FINDING_RULE_TITLES[ruleKey] ?? ruleKey
          const hasSevere = items.some((f) => f.severity === 'ERROR')
          const topSeverity = hasSevere ? 'ERROR' : items[0]?.severity ?? 'INFO'
          const IconComp = SEVERITY_ICONS[topSeverity] ?? InformationCircleIcon
          const color = SEVERITY_COLORS[topSeverity] ?? 'gray'

          return (
            <AccordionItem key={ruleKey} borderColor="#E2E8F0" mb={1}>
              <AccordionButton py={2} px={3} borderRadius="8px" _hover={{ bg: '#F8FAFC' }}>
                <Flex flex="1" align="center" gap={2} textAlign="left">
                  <Icon as={IconComp} boxSize={4} color={`${color}.500`} />
                  <Text fontSize="sm" fontWeight="600" flex="1">{title}</Text>
                  <Badge colorScheme={color} variant="subtle" fontSize="10px" px={1.5} borderRadius="full">
                    {items.length}
                  </Badge>
                </Flex>
                <AccordionIcon />
              </AccordionButton>
              <AccordionPanel pb={2} px={3}>
                <VStack align="stretch" spacing={1.5}>
                  {items.slice(0, 50).map((finding, idx) => (
                    <Box key={idx} bg="#F8FAFC" px={3} py={2} borderRadius="8px">
                      <Text fontSize="xs" color="gray.700">{finding.message}</Text>
                      {finding.hint && (
                        <Text fontSize="xs" color="gray.400" mt={0.5}>{finding.hint}</Text>
                      )}
                      {onNavigate && finding.offering_id && (
                        <Button
                          size="xs"
                          variant="link"
                          colorScheme="blue"
                          mt={1}
                          onClick={() => onNavigate(finding)}
                        >
                          Open in grid →
                        </Button>
                      )}
                    </Box>
                  ))}
                  {items.length > 50 && (
                    <Text fontSize="xs" color="gray.400" textAlign="center">
                      +{items.length - 50} more findings
                    </Text>
                  )}
                </VStack>
              </AccordionPanel>
            </AccordionItem>
          )
        })}
      </Accordion>
    </Box>
  )
}
