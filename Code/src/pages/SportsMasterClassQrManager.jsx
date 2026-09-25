// src/pages/SportsMasterClassQrManager.jsx
// Admin screen: Upload + crop + activate/deactivate QR codes (max 3, random rotation)
import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Box, Flex, Text, Card, useToast, useColorModeValue, VStack, HStack,
  Button, Heading, FormControl, FormLabel, Input, Switch, Badge,
  Alert, AlertIcon, AlertDescription, SimpleGrid, Spinner, Image,
  Modal, ModalOverlay, ModalContent, ModalHeader, ModalCloseButton,
  ModalBody, ModalFooter, useDisclosure, IconButton, Tooltip,
  AlertDialog, AlertDialogBody, AlertDialogFooter, AlertDialogHeader,
  AlertDialogContent, AlertDialogOverlay,
} from '@chakra-ui/react';
import {
  PlusIcon, TrashIcon, ArrowUpTrayIcon,
} from '@heroicons/react/24/outline';
import { sportsMasterClassService } from '../services/sportsMasterClassService';

export default function SportsMasterClassQrManager() {
  const [qrCodes, setQrCodes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);

  // Upload form state
  const { isOpen, onOpen, onClose } = useDisclosure();
  const [label, setLabel] = useState('');
  const [accountName, setAccountName] = useState('');
  const [upiVpa, setUpiVpa] = useState('');
  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const fileInputRef = useRef(null);

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState(null);
  const cancelDeleteRef = useRef();

  const toast = useToast();
  const cardBg = useColorModeValue('white', 'gray.800');

  const fetchQrCodes = useCallback(async () => {
    setLoading(true);
    try {
      const res = await sportsMasterClassService.getQrCodes();
      setQrCodes(res.data || []);
    } catch (error) {
      toast({ title: 'Error loading QR codes', description: error.message, status: 'error', duration: 4000 });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => { fetchQrCodes(); }, [fetchQrCodes]);

  const handleFileSelect = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setSelectedFile(file);
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
  };

  const handleUpload = async () => {
    if (!label || !accountName || !upiVpa) {
      toast({ title: 'All fields are required', status: 'warning', duration: 3000 });
      return;
    }
    if (!selectedFile) {
      toast({ title: 'Please select a QR image', status: 'warning', duration: 3000 });
      return;
    }
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('image', selectedFile);
      formData.append('label', label.trim());
      formData.append('account_holder_name', accountName.trim());
      formData.append('upi_vpa', upiVpa.trim());

      await sportsMasterClassService.uploadQrCode(formData);
      toast({ title: 'QR code uploaded', status: 'success', duration: 3000 });
      resetForm();
      onClose();
      fetchQrCodes();
    } catch (error) {
      const msg = error.response?.data?.message || error.message;
      toast({ title: 'Upload failed', description: msg, status: 'error', duration: 5000 });
    } finally {
      setUploading(false);
    }
  };

  const resetForm = () => {
    setLabel('');
    setAccountName('');
    setUpiVpa('');
    setSelectedFile(null);
    setPreviewUrl('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleToggleActive = async (qr) => {
    try {
      await sportsMasterClassService.toggleQrActive(qr.id, !qr.is_active);
      toast({
        title: `QR ${qr.is_active ? 'deactivated' : 'activated'}`,
        status: qr.is_active ? 'info' : 'success',
        duration: 3000,
      });
      fetchQrCodes();
    } catch (error) {
      toast({ title: 'Error', description: error.response?.data?.message || error.message, status: 'error', duration: 4000 });
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await sportsMasterClassService.deleteQrCode(deleteTarget.id);
      toast({ title: 'QR code deleted', status: 'success', duration: 3000 });
      setDeleteTarget(null);
      fetchQrCodes();
    } catch (error) {
      toast({ title: 'Error', description: error.response?.data?.message || error.message, status: 'error', duration: 4000 });
    }
  };

  const canUploadMore = qrCodes.length < 3;
  const activeCount = qrCodes.filter(q => q.is_active).length;

  return (
    <Box p={{ base: 4, md: 6 }} maxW="1000px" mx="auto">
      <Flex justify="space-between" align="center" mb={2} flexWrap="wrap" gap={3}>
        <Box>
          <Heading size="lg" color="vrv.500">MasterClass QR Codes</Heading>
          <Text fontSize="sm" color="gray.500" mt={1}>
            Manage payment QR codes • {qrCodes.length}/3 slots used • {activeCount} active
          </Text>
        </Box>
        <Tooltip
          label={canUploadMore ? 'Upload a new QR code' : 'Maximum of 3 QR codes — delete one to add another'}
          hasArrow
        >
          <Button
            leftIcon={<Box as={PlusIcon} w={4} h={4} />}
            colorScheme="teal" size="sm"
            onClick={() => { resetForm(); onOpen(); }}
            isDisabled={!canUploadMore}
          >
            Upload New QR
          </Button>
        </Tooltip>
      </Flex>

      {/* Info banner */}
      <Alert status="info" borderRadius="md" mb={5} fontSize="sm" variant="subtle">
        <AlertIcon />
        <AlertDescription>
          These QR codes are shown to students in <strong>random rotation</strong> to spread payment volume across accounts — there is no single "active" QR.
        </AlertDescription>
      </Alert>

      {loading ? (
        <Flex justify="center" p={10}><Spinner size="lg" color="teal.500" /></Flex>
      ) : qrCodes.length === 0 ? (
        <Card bg={cardBg} p={10} shadow="sm" borderRadius="lg" textAlign="center">
          <Text color="gray.500" mb={3}>No QR codes uploaded yet</Text>
          <Button colorScheme="teal" size="sm" onClick={() => { resetForm(); onOpen(); }}>
            Upload First QR Code
          </Button>
        </Card>
      ) : (
        <SimpleGrid columns={{ base: 1, md: 2, lg: 3 }} spacing={4}>
          {qrCodes.map(qr => (
            <Card key={qr.id} bg={cardBg} shadow="sm" borderRadius="lg" overflow="hidden"
              border="2px solid" borderColor={qr.is_active ? 'green.200' : 'gray.200'}
              opacity={qr.is_active ? 1 : 0.7}
              transition="all 0.2s"
            >
              {/* QR Image */}
              <Box bg="gray.50" p={4} textAlign="center">
                {qr.image_path ? (
                  <Image
                    src={qr.image_path}
                    alt={qr.label}
                    maxH="180px"
                    mx="auto"
                    borderRadius="md"
                    objectFit="contain"
                    fallback={<Box h="180px" bg="gray.100" borderRadius="md" display="flex" alignItems="center" justifyContent="center"><Text color="gray.400" fontSize="sm">No image</Text></Box>}
                  />
                ) : (
                  <Box h="180px" bg="gray.100" borderRadius="md" display="flex" alignItems="center" justifyContent="center">
                    <Text color="gray.400" fontSize="sm">No image</Text>
                  </Box>
                )}
              </Box>

              {/* Info */}
              <Box p={4}>
                <HStack justify="space-between" mb={2}>
                  <Text fontWeight="bold" fontSize="sm" isTruncated>{qr.label}</Text>
                  <Badge colorScheme={qr.is_active ? 'green' : 'gray'} fontSize="xs">
                    {qr.is_active ? 'Active' : 'Inactive'}
                  </Badge>
                </HStack>
                <VStack align="start" spacing={1} mb={3}>
                  <Text fontSize="xs" color="gray.600">
                    <strong>Account:</strong> {qr.account_holder_name}
                  </Text>
                  <Text fontSize="xs" color="gray.500" fontFamily="mono">
                    {qr.upi_vpa}
                  </Text>
                </VStack>

                {/* Actions */}
                <HStack spacing={2}>
                  <Button
                    size="xs"
                    colorScheme={qr.is_active ? 'gray' : 'green'}
                    variant="outline"
                    onClick={() => handleToggleActive(qr)}
                    flex={1}
                  >
                    {qr.is_active ? 'Deactivate' : 'Activate'}
                  </Button>
                  <Tooltip label="Delete QR code">
                    <IconButton
                      icon={<Box as={TrashIcon} w={4} h={4} />}
                      size="xs" variant="ghost" colorScheme="red"
                      onClick={() => setDeleteTarget(qr)}
                      aria-label="Delete QR code"
                    />
                  </Tooltip>
                </HStack>
              </Box>
            </Card>
          ))}
        </SimpleGrid>
      )}

      {/* Upload Modal */}
      <Modal isOpen={isOpen} onClose={onClose} size="md" isCentered>
        <ModalOverlay />
        <ModalContent>
          <ModalHeader>Upload New QR Code</ModalHeader>
          <ModalCloseButton />
          <ModalBody pb={4}>
            <VStack spacing={4}>
              <FormControl isRequired>
                <FormLabel fontSize="sm">Label</FormLabel>
                <Input size="sm" placeholder="e.g. Account A" value={label}
                  onChange={(e) => setLabel(e.target.value)} />
              </FormControl>
              <FormControl isRequired>
                <FormLabel fontSize="sm">Account Holder Name</FormLabel>
                <Input size="sm" placeholder="e.g. John Doe" value={accountName}
                  onChange={(e) => setAccountName(e.target.value)} />
              </FormControl>
              <FormControl isRequired>
                <FormLabel fontSize="sm">UPI VPA</FormLabel>
                <Input size="sm" placeholder="e.g. john@upi" value={upiVpa}
                  onChange={(e) => setUpiVpa(e.target.value)} />
              </FormControl>
              <FormControl isRequired>
                <FormLabel fontSize="sm">QR Code Image</FormLabel>
                <Input
                  ref={fileInputRef}
                  type="file" accept="image/*" size="sm"
                  onChange={handleFileSelect}
                  sx={{ '::file-selector-button': { bg: 'teal.50', border: 'none', px: 3, py: 1, mr: 3, borderRadius: 'md', cursor: 'pointer', fontSize: 'sm' } }}
                />
              </FormControl>
              {previewUrl && (
                <Box textAlign="center" w="100%">
                  <Image src={previewUrl} alt="Preview" maxH="200px" mx="auto" borderRadius="md" border="1px solid" borderColor="gray.200" />
                </Box>
              )}
            </VStack>
          </ModalBody>
          <ModalFooter>
            <Button variant="ghost" mr={3} onClick={onClose} size="sm">Cancel</Button>
            <Button colorScheme="teal" size="sm" onClick={handleUpload} isLoading={uploading}
              leftIcon={<Box as={ArrowUpTrayIcon} w={4} h={4} />}>
              Upload
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* Delete Confirmation */}
      <AlertDialog isOpen={!!deleteTarget} leastDestructiveRef={cancelDeleteRef} onClose={() => setDeleteTarget(null)} isCentered>
        <AlertDialogOverlay>
          <AlertDialogContent>
            <AlertDialogHeader fontSize="md">Delete QR Code</AlertDialogHeader>
            <AlertDialogBody fontSize="sm">
              Are you sure you want to delete <strong>{deleteTarget?.label}</strong> ({deleteTarget?.account_holder_name})?
              This will free a slot for a new QR code.
            </AlertDialogBody>
            <AlertDialogFooter>
              <Button ref={cancelDeleteRef} onClick={() => setDeleteTarget(null)} size="sm">Cancel</Button>
              <Button colorScheme="red" onClick={handleDelete} ml={3} size="sm">Delete</Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialogOverlay>
      </AlertDialog>
    </Box>
  );
}
