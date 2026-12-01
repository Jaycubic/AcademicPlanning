import { useEffect, useState } from 'react'
import PropTypes from 'prop-types'
import {
  Badge,
  Box,
  Button,
  FormControl,
  FormHelperText,
  FormLabel,
  Flex,
  Input,
  Modal,
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalFooter,
  ModalHeader,
  ModalOverlay,
  Spinner,
  Tag,
  TagCloseButton,
  TagLabel,
  Text,
  Textarea,
  useToast,
  VStack,
  Wrap,
  WrapItem,
} from '@chakra-ui/react'
import { adminApi } from '../../services/programChangeService'

export default function PoolEditor({ isOpen, onClose, pool, onSaved }) {
  const toast = useToast()
  const isEditing = !!pool?.id

  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [selectedMembers, setSelectedMembers] = useState([]) // [{ userId, username, email }]
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState([])
  const [searchLoading, setSearchLoading] = useState(false)
  const [saveBusy, setSaveBusy] = useState(false)

  useEffect(() => {
    if (pool) {
      setName(pool.name || '')
      setDescription(pool.description || '')
      setSelectedMembers(
        (pool.members || []).map((m) => ({
          userId: m.userId,
          username: m.username,
          email: m.email,
        }))
      )
    } else {
      setName('')
      setDescription('')
      setSelectedMembers([])
    }
    setSearchQuery('')
    setSearchResults([])
  }, [pool, isOpen])

  // Loads every user as soon as the editor opens (empty search); typing narrows the list.
  useEffect(() => {
    if (!isOpen) return undefined
    let active = true
    const delay = searchQuery.trim() === '' ? 0 : 300
    const timer = setTimeout(async () => {
      setSearchLoading(true)
      try {
        const users = await adminApi.searchUsers(searchQuery.trim())
        if (active) setSearchResults(users || [])
      } catch (err) {
        if (active) {
          toast({
            status: 'error',
            title: err?.response?.data?.error?.message || 'Search failed',
          })
        }
      } finally {
        if (active) setSearchLoading(false)
      }
    }, delay)

    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [searchQuery, isOpen, toast])

  const addMember = (user) => {
    if (!selectedMembers.some((m) => m.userId === user.id)) {
      setSelectedMembers((prev) => [
        ...prev,
        { userId: user.id, username: user.username, email: user.email },
      ])
    }
  }

  const removeMember = (userId) => {
    setSelectedMembers((prev) => prev.filter((m) => m.userId !== userId))
  }

  const handleSave = async (e) => {
    e.preventDefault()
    if (!name.trim()) {
      toast({ status: 'warning', title: 'Pool name is required' })
      return
    }
    if (selectedMembers.length === 0) {
      toast({ status: 'warning', title: 'At least one member is required' })
      return
    }

    setSaveBusy(true)
    try {
      const body = {
        name: name.trim(),
        description: description.trim() || null,
        memberIds: selectedMembers.map((m) => m.userId),
      }
      if (isEditing) {
        await adminApi.updatePool(pool.id, body)
        toast({ status: 'success', title: 'Pool updated successfully' })
      } else {
        await adminApi.createPool(body)
        toast({ status: 'success', title: 'Pool created successfully' })
      }
      onClose()
      if (onSaved) onSaved()
    } catch (err) {
      toast({
        status: 'error',
        title: err?.response?.data?.error?.message || err?.message || 'Failed to save pool',
      })
    } finally {
      setSaveBusy(false)
    }
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="lg">
      <ModalOverlay />
      <ModalContent>
        <form onSubmit={handleSave}>
          <ModalHeader>{isEditing ? 'Edit Approver Pool' : 'Create Approver Pool'}</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            <VStack spacing={4} align="stretch">
              <FormControl isRequired>
                <FormLabel fontSize="sm" fontWeight="bold">
                  Pool Name
                </FormLabel>
                <Input
                  placeholder="e.g. Dean's Office, Faculty Council"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={120}
                  autoFocus
                />
              </FormControl>

              <FormControl>
                <FormLabel fontSize="sm" fontWeight="bold">
                  Description
                </FormLabel>
                <Textarea
                  placeholder="Describe the pool's role or department..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={2}
                />
              </FormControl>

              <FormControl isRequired>
                <FormLabel fontSize="sm" fontWeight="bold">
                  Members ({selectedMembers.length})
                </FormLabel>
                <Wrap spacing={2} mb={3}>
                  {selectedMembers.map((m) => (
                    <WrapItem key={m.userId}>
                      <Tag size="md" colorScheme="blue" borderRadius="full">
                        <TagLabel>{m.username} ({m.email})</TagLabel>
                        <TagCloseButton onClick={() => removeMember(m.userId)} />
                      </Tag>
                    </WrapItem>
                  ))}
                </Wrap>

                <Input
                  placeholder="Search all staff by name or email..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                <FormHelperText fontSize="xs">
                  Every active user is listed; type to narrow by username or university email.
                </FormHelperText>

                {searchLoading && (
                  <Flex justify="center" py={2}>
                    <Spinner size="sm" color="blue.500" />
                  </Flex>
                )}

                {searchResults.length > 0 && (
                  <Box
                    borderWidth="1px"
                    borderColor="gray.200"
                    borderRadius="md"
                    maxH="260px"
                    overflowY="auto"
                    mt={1}
                    bg="white"
                    boxShadow="sm"
                  >
                    {searchResults.map((u) => {
                      const already = selectedMembers.some((m) => m.userId === u.id)
                      return (
                        <Flex
                          key={u.id}
                          p={2}
                          justify="space-between"
                          align="center"
                          _hover={{ bg: 'blue.50', cursor: already ? 'default' : 'pointer' }}
                          onClick={() => !already && addMember(u)}
                        >
                          <Box>
                            <Text fontSize="sm" fontWeight="semibold">
                              {u.username}
                            </Text>
                            <Text fontSize="xs" color="gray.500">
                              {u.email} {u.department ? `• ${u.department}` : ''}
                            </Text>
                          </Box>
                          {already ? (
                            <Badge colorScheme="gray">Added</Badge>
                          ) : (
                            <Button size="xs" colorScheme="blue" variant="ghost">
                              Add
                            </Button>
                          )}
                        </Flex>
                      )
                    })}
                  </Box>
                )}
              </FormControl>
            </VStack>
          </ModalBody>
          <ModalFooter>
            <Button variant="ghost" mr={3} onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              colorScheme="blue"
              isLoading={saveBusy}
              isDisabled={!name.trim() || selectedMembers.length === 0}
            >
              {isEditing ? 'Save Changes' : 'Create Pool'}
            </Button>
          </ModalFooter>
        </form>
      </ModalContent>
    </Modal>
  )
}

PoolEditor.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  pool: PropTypes.object,
  onSaved: PropTypes.func,
}
