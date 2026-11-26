// src/components/planning/ColumnPicker.jsx
import {
  Popover, PopoverTrigger, PopoverContent, PopoverBody,
  Button, Checkbox, VStack, Text, Flex, Divider,
} from '@chakra-ui/react'
import { ViewColumnsIcon } from '@heroicons/react/24/outline'
import { useState, useEffect } from 'react'

/**
 * Column visibility picker with localStorage persistence.
 * Props: { columns: [{key, label, defaultVisible, locked}], storageKey, visibleKeys, onChange(keys) }
 */
export function ColumnPicker({ columns = [], storageKey, visibleKeys, onChange }) {
  const [visible, setVisible] = useState(() => {
    if (storageKey) {
      try {
        const saved = localStorage.getItem(storageKey)
        if (saved) return new Set(JSON.parse(saved))
      } catch { /* ignore */ }
    }
    if (visibleKeys) return new Set(visibleKeys)
    return new Set(columns.filter((c) => c.defaultVisible !== false).map((c) => c.key))
  })

  useEffect(() => {
    if (storageKey) {
      localStorage.setItem(storageKey, JSON.stringify([...visible]))
    }
    onChange?.([...visible])
  }, [visible]) // eslint-disable-line react-hooks/exhaustive-deps

  function toggle(key) {
    setVisible((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  function reset() {
    const defaults = new Set(columns.filter((c) => c.defaultVisible !== false && !c.locked).map((c) => c.key))
    columns.filter((c) => c.locked).forEach((c) => defaults.add(c.key))
    setVisible(defaults)
  }

  return (
    <Popover placement="bottom-end" isLazy>
      <PopoverTrigger>
        <Button size="sm" variant="outline" leftIcon={<ViewColumnsIcon className="h-4 w-4" />} borderRadius="8px">
          Columns
        </Button>
      </PopoverTrigger>
      <PopoverContent w="220px" borderRadius="12px" boxShadow="xl" border="1px solid #E2E8F0">
        <PopoverBody p={3}>
          <Flex justify="space-between" align="center" mb={2}>
            <Text fontSize="xs" fontWeight="600" color="gray.500" textTransform="uppercase" letterSpacing="wider">
              Columns
            </Text>
            <Button size="xs" variant="ghost" colorScheme="blue" onClick={reset}>
              Reset
            </Button>
          </Flex>
          <Divider mb={2} />
          <VStack align="stretch" spacing={1} maxH="300px" overflowY="auto">
            {columns.map((col) => (
              <Checkbox
                key={col.key}
                isChecked={visible.has(col.key)}
                isDisabled={col.locked}
                onChange={() => toggle(col.key)}
                size="sm"
                colorScheme="blue"
              >
                <Text fontSize="sm" color={col.locked ? 'gray.400' : 'gray.700'}>
                  {col.label}
                </Text>
              </Checkbox>
            ))}
          </VStack>
        </PopoverBody>
      </PopoverContent>
    </Popover>
  )
}
