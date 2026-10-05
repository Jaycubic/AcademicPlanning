// src/components/planning/PageShell.jsx
import {
  Box, Flex, Heading, Text, HStack, Alert, AlertIcon, Spinner, Center,
} from '@chakra-ui/react'
import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { CycleSwitcher } from './CycleSwitcher'
import { TOKENS } from './tokens'
import { pipelineService } from '../../services/planning/pipelineService'
import { authService } from '../../services/authService'
import { NextStepBanner } from './guide/NextStepBanner'
import { HelpButton } from './guide/HelpButton'

/**
 * Standard page shell for all planning pages.
 * Props: { title, subtitle, actions, showCycleSwitcher, cycles, selectedCycleId,
 *           onCycleSelect, cycle, children }
 */
export function PageShell({
  title,
  subtitle,
  actions,
  showCycleSwitcher = true,
  cycles = [],
  selectedCycleId,
  onCycleSelect,
  cycle,
  children,
  isLoadingCycles,
}) {
  const user = authService.getCurrentUser()
  const isAdmin = user?.role === 'admin'
  const location = useLocation()

  // Engine health banner (admin pages only, poll every 30s)
  const [engineDown, setEngineDown] = useState(false)
  useEffect(() => {
    if (!isAdmin) return
    let mounted = true
    async function check() {
      try {
        await pipelineService.engineHealth()
        if (mounted) setEngineDown(false)
      } catch {
        if (mounted) setEngineDown(true)
      }
    }
    check()
    const iv = setInterval(check, 30_000)
    return () => { mounted = false; clearInterval(iv) }
  }, [isAdmin])

  const isLocked = cycle?.status === 'LOCKED' || cycle?.is_baseline

  return (
    <Box px={[4, 6, 8]} pt={4} pb={6} minH="100%">
      {/* Banners */}
      {engineDown && isAdmin && (
        <Alert status="error" borderRadius="12px" mb={3} fontSize="sm">
          <AlertIcon />
          Sectioning engine is unavailable. Preview and Apply are disabled until it recovers.
        </Alert>
      )}
      {cycle?.is_baseline && (
        <Alert status="success" borderRadius="12px" mb={3} fontSize="sm">
          <AlertIcon />
          This is a baseline (golden copy) cycle — all edits are disabled.
        </Alert>
      )}
      {isLocked && !cycle?.is_baseline && (
        <Alert status="warning" borderRadius="12px" mb={3} fontSize="sm">
          <AlertIcon />
          This cycle is <strong>LOCKED</strong> — structural edits are disabled.
        </Alert>
      )}

      {/* Next-step guide banner (hidden on Planning Home) */}
      <NextStepBanner cycleId={cycle?.id || selectedCycleId} />

      {/* Header row */}
      <Flex
        align={{ base: 'flex-start', md: 'center' }}
        justify="space-between"
        gap={4}
        direction={{ base: 'column', md: 'row' }}
        mb={5}
        flexWrap="wrap"
      >
        <Box>
          <Heading size="md" color={TOKENS.titleColor} letterSpacing="tight">
            {title}
          </Heading>
          {subtitle && (
            <Text fontSize="sm" color={TOKENS.textMuted} mt={0.5}>
              {subtitle}
            </Text>
          )}
        </Box>

        <HStack spacing={3} flexWrap="wrap">
          {showCycleSwitcher && (
            <CycleSwitcher
              cycles={cycles}
              selectedId={selectedCycleId}
              onSelect={onCycleSelect}
              isLoading={isLoadingCycles}
            />
          )}
          {actions}
          <HelpButton currentRoute={location.pathname} />
        </HStack>
      </Flex>

      {children}
    </Box>
  )
}
