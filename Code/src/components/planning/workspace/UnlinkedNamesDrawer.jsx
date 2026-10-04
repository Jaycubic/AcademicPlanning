// src/components/planning/workspace/UnlinkedNamesDrawer.jsx
import {
  Drawer, DrawerBody, DrawerCloseButton, DrawerContent, DrawerHeader, DrawerOverlay,
  VStack, HStack, Text, Button, Tag, Alert, AlertIcon, Box, Divider, Spinner,
  useDisclosure, Wrap, WrapItem,
} from '@chakra-ui/react';
import { useEffect, useState } from 'react';
import { facultyService } from '../../../services/planning/facultyService';
import { FacultyPicker } from './FacultyPicker';

/**
 * Drawer for linking raw faculty names to faculty records.
 */
export function UnlinkedNamesDrawer({ isOpen, onClose, cycleId, feedbackMap, scope, onLinked }) {
  const [items, setItems] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [linkingId, setLinkingId] = useState(null);
  const [showPickerFor, setShowPickerFor] = useState(null);

  useEffect(() => {
    if (!isOpen || !cycleId) return;
    setIsLoading(true);
    facultyService.unlinked({ cycle_id: cycleId, limit: 50 })
      .then((res) => setItems(res?.data ?? []))
      .catch(() => setItems([]))
      .finally(() => setIsLoading(false));
  }, [isOpen, cycleId]);

  async function linkTo(rawName, facultyId) {
    setLinkingId(rawName);
    try {
      await facultyService.createAlias({ raw: rawName, faculty_id: facultyId, apply_to_cycle_id: cycleId });
      setItems((prev) => prev.filter((i) => i.raw_name !== rawName));
      onLinked?.();
    } catch {
      // silently fail
    } finally {
      setLinkingId(null);
      setShowPickerFor(null);
    }
  }

  return (
    <Drawer isOpen={isOpen} onClose={onClose} placement="right" size="md">
      <DrawerOverlay />
      <DrawerContent>
        <DrawerCloseButton />
        <DrawerHeader borderBottomWidth="1px">
          Unlinked faculty names
          <Text fontSize="xs" color="gray.500" fontWeight="normal" mt={0.5}>
            Linking remembers this spelling for future cycles
          </Text>
        </DrawerHeader>
        <DrawerBody py={4}>
          {isLoading ? (
            <HStack justify="center" py={8}><Spinner /></HStack>
          ) : items.length === 0 ? (
            <Text fontSize="sm" color="green.600" textAlign="center" py={8}>
              ✓ No unlinked names
            </Text>
          ) : (
            <VStack align="stretch" spacing={4} divider={<Divider />}>
              {items.map((item) => (
                <Box key={item.raw_name}>
                  <VStack align="start" spacing={2}>
                    <HStack justify="space-between" w="100%">
                      <Text fontWeight="semibold" fontSize="sm">{item.raw_name}</Text>
                      <Tag size="sm" colorScheme="gray">Used in {item.section_count} sections</Tag>
                    </HStack>

                    {item.joint && (
                      <Alert status="warning" size="sm" py={1} px={2} borderRadius="md" fontSize="xs">
                        <AlertIcon boxSize={3} />
                        Contains several names — split into Primary and Secondary
                        <Button
                          size="xs"
                          variant="link"
                          colorScheme="orange"
                          ml={1}
                          onClick={() => onClose()}
                        >
                          Open sections
                        </Button>
                      </Alert>
                    )}

                    {/* Course chips */}
                    {item.courses?.length > 0 && (
                      <Wrap>
                        {item.courses.map((c) => (
                          <WrapItem key={c}>
                            <Tag size="xs" colorScheme="blue" variant="subtle">{c}</Tag>
                          </WrapItem>
                        ))}
                      </Wrap>
                    )}

                    {/* Quick-link suggestions */}
                    {item.suggestions?.map((s) => (
                      <Button
                        key={s.faculty_id}
                        size="xs"
                        variant="outline"
                        colorScheme="blue"
                        isLoading={linkingId === item.raw_name}
                        onClick={() => linkTo(item.raw_name, s.faculty_id)}
                      >
                        Link to {s.name} · {s.department_short}
                      </Button>
                    ))}

                    {/* Search another */}
                    {showPickerFor === item.raw_name ? (
                      <Box w="100%">
                        <FacultyPicker
                          role="PRIMARY"
                          cycleId={cycleId}
                          feedbackMap={feedbackMap}
                          isAdmin={scope?.is_admin}
                          onSelect={(payload) => {
                            if (payload?.faculty_id) linkTo(item.raw_name, payload.faculty_id);
                          }}
                          onClose={() => setShowPickerFor(null)}
                        />
                      </Box>
                    ) : (
                      <Button
                        size="xs"
                        variant="ghost"
                        onClick={() => setShowPickerFor(item.raw_name)}
                      >
                        Search another person…
                      </Button>
                    )}
                  </VStack>
                </Box>
              ))}
            </VStack>
          )}
        </DrawerBody>
      </DrawerContent>
    </Drawer>
  );
}
