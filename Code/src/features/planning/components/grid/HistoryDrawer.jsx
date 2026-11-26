// src/components/planning/grid/HistoryDrawer.jsx
import { useState, useEffect } from 'react'
import {
  Drawer, DrawerOverlay, DrawerContent, DrawerHeader, DrawerBody,
  DrawerCloseButton, Box, Flex, Text, Badge, Table, Thead, Tbody,
  Tr, Th, Td, Spinner, Tooltip, Stack, Divider,
} from '@chakra-ui/react'
import { format } from 'date-fns'
import { gridService } from '../../../../services/planning/gridService'

export function HistoryDrawer({
  isOpen,
  onClose,
  sectionPk,
  sectionId,
}) {
  const [history, setHistory] = useState([])
  const [isLoading, setIsLoading] = useState(false)

  useEffect(() => {
    if (!isOpen || !sectionPk) return
    let mounted = true
    async function loadHistory() {
      setIsLoading(true)
      try {
        const res = await gridService.history(sectionPk)
        if (mounted) {
          setHistory(res?.data ?? res ?? [])
        }
      } catch (err) {
        console.error('Failed to load history', err)
      } finally {
        if (mounted) setIsLoading(false)
      }
    }
    loadHistory()
    return () => { mounted = false }
  }, [isOpen, sectionPk])

  function formatVal(val) {
    if (val === null || val === undefined) return '—'
    if (typeof val === 'object') return JSON.stringify(val)
    return String(val)
  }

  return (
    <Drawer isOpen={isOpen} placement="right" onClose={onClose} size="md">
      <DrawerOverlay backdropFilter="blur(2px)" />
      <DrawerContent>
        <DrawerCloseButton />
        <DrawerHeader fontSize="md" fontWeight="bold">
          Audit History: {sectionId || `Section #${sectionPk}`}
        </DrawerHeader>

        <DrawerBody>
          {isLoading ? (
            <Flex justify="center" align="center" py={12}>
              <Spinner size="md" color="blue.500" />
            </Flex>
          ) : history.length === 0 ? (
            <Flex justify="center" align="center" py={12}>
              <Text fontSize="sm" color="gray.400">No audit history entries found.</Text>
            </Flex>
          ) : (
            <Stack spacing={4} pb={6}>
              {history.map((item, idx) => {
                const dateStr = item.created_at
                  ? format(new Date(item.created_at), 'dd MMM yyyy HH:mm')
                  : '—'
                const diff = item.diff || item.changes || {}
                const diffKeys = Object.keys(diff)

                return (
                  <Box
                    key={item.id || idx}
                    p={3.5}
                    border="1px solid #E2E8F0"
                    borderRadius="12px"
                    bg="white"
                    shadow="2xs"
                  >
                    <Flex justify="space-between" align="center" mb={2}>
                      <Badge
                        colorScheme={
                          item.action === 'CREATE' ? 'green' :
                          item.action === 'CANCEL' || item.action === 'DELETE' ? 'red' :
                          item.action === 'MERGE' ? 'purple' : 'blue'
                        }
                        fontSize="10px"
                      >
                        {item.action || 'UPDATE'}
                      </Badge>
                      <Text fontSize="10px" color="gray.400">{dateStr}</Text>
                    </Flex>

                    <Text fontSize="xs" color="gray.600" mb={2}>
                      By: <strong>{item.user_email || item.created_by || 'System Engine'}</strong>
                    </Text>

                    {diffKeys.length > 0 && (
                      <Box border="1px solid #F1F5F9" borderRadius="8px" overflow="hidden" mt={2}>
                        <Table size="xs" variant="simple">
                          <Thead bg="gray.50">
                            <Tr>
                              <Th fontSize="9px">Field</Th>
                              <Th fontSize="9px">Before</Th>
                              <Th fontSize="9px">After</Th>
                            </Tr>
                          </Thead>
                          <Tbody>
                            {diffKeys.map((k) => {
                              const before = formatVal(diff[k]?.before ?? diff[k]?.[0])
                              const after = formatVal(diff[k]?.after ?? diff[k]?.[1])
                              return (
                                <Tr key={k} fontSize="11px">
                                  <Td fontWeight="600" fontFamily="mono" color="gray.700">{k}</Td>
                                  <Td color="red.600" maxW="120px" overflow="hidden" textOverflow="ellipsis" whiteSpace="nowrap">
                                    <Tooltip label={before}>{before}</Tooltip>
                                  </Td>
                                  <Td color="green.600" maxW="120px" overflow="hidden" textOverflow="ellipsis" whiteSpace="nowrap">
                                    <Tooltip label={after}>{after}</Tooltip>
                                  </Td>
                                </Tr>
                              )
                            })}
                          </Tbody>
                        </Table>
                      </Box>
                    )}
                  </Box>
                )
              })}
            </Stack>
          )}
        </DrawerBody>
      </DrawerContent>
    </Drawer>
  )
}
