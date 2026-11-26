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
  Slider, SliderTrack, SliderFilledTrack, SliderThumb,
} from '@chakra-ui/react';
import {
  AddIcon, MinusIcon, CheckIcon, RepeatIcon,
} from '@chakra-ui/icons';
import {
  PlusIcon, TrashIcon, ArrowUpTrayIcon,
} from '@heroicons/react/24/outline';
import { sportsMasterClassService } from '../services/sportsMasterClassService';

const CROP_BOX_SIZE = 300;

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

  // Cropper state
  const [isCropModalOpen, setIsCropModalOpen] = useState(false);
  const [rawImageFile, setRawImageFile] = useState(null);
  const [rawImageSrc, setRawImageSrc] = useState('');
  const [rawImageDimensions, setRawImageDimensions] = useState({ width: 0, height: 0 });
  const [cropZoom, setCropZoom] = useState(1.0);
  const [cropOffset, setCropOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef({ mouseX: 0, mouseY: 0, offsetX: 0, offsetY: 0 });

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState(null);
  const cancelDeleteRef = useRef();

  const toast = useToast();
  const cardBg = useColorModeValue('white', 'gray.800');

  // Compute crop geometry
  const baseScale = (rawImageDimensions.width && rawImageDimensions.height)
    ? Math.max(CROP_BOX_SIZE / rawImageDimensions.width, CROP_BOX_SIZE / rawImageDimensions.height)
    : 1;
  const currentScale = baseScale * cropZoom;
  const dispW = rawImageDimensions.width * currentScale;
  const dispH = rawImageDimensions.height * currentScale;
  const maxPanX = Math.max(0, (dispW - CROP_BOX_SIZE) / 2);
  const maxPanY = Math.max(0, (dispH - CROP_BOX_SIZE) / 2);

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

  // Handle file select and launch cropper
  const handleFileSelect = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setRawImageFile(file);
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new window.Image();
      img.onload = () => {
        setRawImageDimensions({ width: img.naturalWidth, height: img.naturalHeight });
        setRawImageSrc(ev.target.result);
        setCropZoom(1.0);
        setCropOffset({ x: 0, y: 0 });
        setIsCropModalOpen(true);
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  };

  // Zoom handler with offset clamp
  const handleZoomChange = (newZoom) => {
    setCropZoom(newZoom);
    if (!rawImageDimensions.width) return;
    const newScale = baseScale * newZoom;
    const newDispW = rawImageDimensions.width * newScale;
    const newDispH = rawImageDimensions.height * newScale;
    const newMaxX = Math.max(0, (newDispW - CROP_BOX_SIZE) / 2);
    const newMaxY = Math.max(0, (newDispH - CROP_BOX_SIZE) / 2);
    setCropOffset(prev => ({
      x: Math.max(-newMaxX, Math.min(newMaxX, prev.x)),
      y: Math.max(-newMaxY, Math.min(newMaxY, prev.y)),
    }));
  };

  // Mouse pan handlers
  const handleMouseDown = (e) => {
    setIsDragging(true);
    dragStartRef.current = {
      mouseX: e.clientX,
      mouseY: e.clientY,
      offsetX: cropOffset.x,
      offsetY: cropOffset.y,
    };
  };

  const handleMouseMove = (e) => {
    if (!isDragging) return;
    const dx = e.clientX - dragStartRef.current.mouseX;
    const dy = e.clientY - dragStartRef.current.mouseY;
    setCropOffset({
      x: Math.max(-maxPanX, Math.min(maxPanX, dragStartRef.current.offsetX + dx)),
      y: Math.max(-maxPanY, Math.min(maxPanY, dragStartRef.current.offsetY + dy)),
    });
  };

  const handleMouseUp = () => setIsDragging(false);

  // Touch pan handlers
  const handleTouchStart = (e) => {
    if (!e.touches[0]) return;
    setIsDragging(true);
    dragStartRef.current = {
      mouseX: e.touches[0].clientX,
      mouseY: e.touches[0].clientY,
      offsetX: cropOffset.x,
      offsetY: cropOffset.y,
    };
  };

  const handleTouchMove = (e) => {
    if (!isDragging || !e.touches[0]) return;
    const dx = e.touches[0].clientX - dragStartRef.current.mouseX;
    const dy = e.touches[0].clientY - dragStartRef.current.mouseY;
    setCropOffset({
      x: Math.max(-maxPanX, Math.min(maxPanX, dragStartRef.current.offsetX + dx)),
      y: Math.max(-maxPanY, Math.min(maxPanY, dragStartRef.current.offsetY + dy)),
    });
  };

  const handleTouchEnd = () => setIsDragging(false);

  // Wheel zoom
  const handleWheel = (e) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.1 : -0.1;
    const next = Math.max(1.0, Math.min(4.0, cropZoom + delta));
    handleZoomChange(parseFloat(next.toFixed(2)));
  };

  // Apply crop: Render 600x600 square to offscreen canvas
  const handleApplyCrop = () => {
    if (!rawImageSrc || !rawImageDimensions.width) return;
    const img = new window.Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const OUTPUT_SIZE = 600;
      canvas.width = OUTPUT_SIZE;
      canvas.height = OUTPUT_SIZE;
      const ctx = canvas.getContext('2d');

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';

      // Source rectangle
      const cropInImageX = (dispW / 2) - cropOffset.x - (CROP_BOX_SIZE / 2);
      const cropInImageY = (dispH / 2) - cropOffset.y - (CROP_BOX_SIZE / 2);

      const sx = cropInImageX / currentScale;
      const sy = cropInImageY / currentScale;
      const sW = CROP_BOX_SIZE / currentScale;
      const sH = CROP_BOX_SIZE / currentScale;

      ctx.drawImage(img, sx, sy, sW, sH, 0, 0, OUTPUT_SIZE, OUTPUT_SIZE);

      canvas.toBlob((blob) => {
        if (!blob) return;
        const croppedFile = new File([blob], 'masterclass_qr_cropped.png', { type: 'image/png' });
        setSelectedFile(croppedFile);
        const croppedUrl = URL.createObjectURL(blob);
        setPreviewUrl(croppedUrl);
        setIsCropModalOpen(false);
        toast({
          title: 'QR Code Cropped',
          description: 'Only the QR matrix will be displayed to students',
          status: 'success',
          duration: 2500,
        });
      }, 'image/png', 0.95);
    };
    img.src = rawImageSrc;
  };

  // Skip crop: use raw file directly
  const handleSkipCrop = () => {
    if (rawImageFile) {
      setSelectedFile(rawImageFile);
      setPreviewUrl(URL.createObjectURL(rawImageFile));
    }
    setIsCropModalOpen(false);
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
      toast({ title: 'QR code uploaded successfully', status: 'success', duration: 3000 });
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
    setRawImageFile(null);
    setRawImageSrc('');
    setRawImageDimensions({ width: 0, height: 0 });
    setCropZoom(1.0);
    setCropOffset({ x: 0, y: 0 });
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
            colorScheme="blue" size="sm"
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
        <Flex justify="center" p={10}><Spinner size="lg" color="blue.500" /></Flex>
      ) : qrCodes.length === 0 ? (
        <Card bg={cardBg} p={10} shadow="sm" borderRadius="lg" textAlign="center">
          <Text color="gray.500" mb={3}>No QR codes uploaded yet</Text>
          <Button colorScheme="blue" size="sm" onClick={() => { resetForm(); onOpen(); }}>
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
              <Box bg="gray.50" p={4} textAlign="center" display="flex" alignItems="center" justifyContent="center">
                {qr.image_path ? (
                  <Image
                    src={qr.image_path}
                    alt={qr.label}
                    boxSize="180px"
                    mx="auto"
                    borderRadius="md"
                    border="1px solid"
                    borderColor="gray.200"
                    bg="white"
                    p={1}
                    objectFit="contain"
                    fallback={<Box h="180px" w="180px" bg="gray.100" borderRadius="md" display="flex" alignItems="center" justifyContent="center"><Text color="gray.400" fontSize="sm">No image</Text></Box>}
                  />
                ) : (
                  <Box h="180px" w="180px" bg="gray.100" borderRadius="md" display="flex" alignItems="center" justifyContent="center">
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
                    colorScheme={qr.is_active ? 'gray' : 'blue'}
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
                <Input size="sm" placeholder="e.g. Primary Account A" value={label}
                  onChange={(e) => setLabel(e.target.value)} />
              </FormControl>
              <FormControl isRequired>
                <FormLabel fontSize="sm">Account Holder Name</FormLabel>
                <Input size="sm" placeholder="e.g. Saanvi Agrawal" value={accountName}
                  onChange={(e) => setAccountName(e.target.value)} />
              </FormControl>
              <FormControl isRequired>
                <FormLabel fontSize="sm">UPI VPA</FormLabel>
                <Input size="sm" placeholder="e.g. saanvi@okhdfcbank" value={upiVpa}
                  onChange={(e) => setUpiVpa(e.target.value)} />
              </FormControl>
              <FormControl isRequired>
                <FormLabel fontSize="sm">QR Code Image</FormLabel>
                <Input
                  ref={fileInputRef}
                  type="file" accept="image/*" size="sm"
                  onChange={handleFileSelect}
                  sx={{ '::file-selector-button': { bg: 'blue.50', border: 'none', px: 3, py: 1, mr: 3, borderRadius: 'md', cursor: 'pointer', fontSize: 'sm' } }}
                />
              </FormControl>

              {previewUrl && (
                <VStack spacing={2} w="100%" pt={1}>
                  <Box
                    w="180px"
                    h="180px"
                    mx="auto"
                    p={2}
                    borderRadius="xl"
                    border="2px solid"
                    borderColor="blue.400"
                    bg="white"
                    boxShadow="sm"
                    position="relative"
                    display="flex"
                    alignItems="center"
                    justifyContent="center"
                  >
                    <Image
                      src={previewUrl}
                      alt="Cropped Preview"
                      w="100%"
                      h="100%"
                      objectFit="contain"
                      borderRadius="lg"
                    />
                    <Badge
                      position="absolute"
                      top="-8px"
                      right="-8px"
                      colorScheme="green"
                      fontSize="10px"
                      px={2}
                      py={0.5}
                      borderRadius="full"
                      boxShadow="sm"
                    >
                      ✓ QR Ready
                    </Badge>
                  </Box>
                  <HStack justify="center" spacing={2} pt={1}>
                    {rawImageSrc && (
                      <Button
                        size="xs"
                        variant="outline"
                        colorScheme="blue"
                        onClick={() => setIsCropModalOpen(true)}
                        leftIcon={<RepeatIcon />}
                      >
                        Re-crop / Adjust
                      </Button>
                    )}
                    <Button
                      size="xs"
                      variant="ghost"
                      colorScheme="gray"
                      onClick={() => {
                        if (fileInputRef.current) fileInputRef.current.click();
                      }}
                    >
                      Choose Different Image
                    </Button>
                  </HStack>
                </VStack>
              )}
            </VStack>
          </ModalBody>
          <ModalFooter>
            <Button variant="ghost" mr={3} onClick={onClose} size="sm">Cancel</Button>
            <Button colorScheme="blue" size="sm" onClick={handleUpload} isLoading={uploading}
              leftIcon={<Box as={ArrowUpTrayIcon} w={4} h={4} />}>
              Upload
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* Interactive Crop Modal */}
      <Modal
        isOpen={isCropModalOpen}
        onClose={() => setIsCropModalOpen(false)}
        size="md"
        isCentered
        closeOnOverlayClick={false}
      >
        <ModalOverlay bg="blackAlpha.700" backdropFilter="blur(4px)" />
        <ModalContent borderRadius="xl" overflow="hidden">
          <ModalHeader pb={1} bg="gray.50" borderBottom="1px solid" borderColor="gray.200">
            <Text fontSize="md" fontWeight="bold" color="gray.800">
              Crop QR Code
            </Text>
            <Text fontSize="xs" fontWeight="normal" color="gray.500" mt={0.5}>
              Drag and zoom to isolate <strong>only the square QR matrix</strong>. Recipient details & UPI ID are stored in the database.
            </Text>
          </ModalHeader>
          <ModalCloseButton />

          <ModalBody p={5} bg="gray.900" textAlign="center">
            {/* Viewport Frame */}
            <Box
              w={`${CROP_BOX_SIZE}px`}
              h={`${CROP_BOX_SIZE}px`}
              mx="auto"
              position="relative"
              overflow="hidden"
              borderRadius="xl"
              bg="black"
              cursor={isDragging ? 'grabbing' : 'grab'}
              userSelect="none"
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUp}
              onMouseLeave={handleMouseUp}
              onTouchStart={handleTouchStart}
              onTouchMove={handleTouchMove}
              onTouchEnd={handleTouchEnd}
              onWheel={handleWheel}
              boxShadow="0 0 0 2px #2563EB, 0 10px 25px rgba(0,0,0,0.5)"
            >
              {rawImageSrc && (
                <img
                  src={rawImageSrc}
                  alt="Crop source"
                  draggable={false}
                  style={{
                    position: 'absolute',
                    width: `${dispW}px`,
                    height: `${dispH}px`,
                    maxWidth: 'none',
                    maxHeight: 'none',
                    left: '50%',
                    top: '50%',
                    transform: `translate(calc(-50% + ${cropOffset.x}px), calc(-50% + ${cropOffset.y}px))`,
                    pointerEvents: 'none',
                    userSelect: 'none',
                  }}
                />
              )}

              {/* 3x3 Dashed Guide Grid */}
              <Box
                position="absolute"
                inset={0}
                pointerEvents="none"
                display="grid"
                gridTemplateColumns="repeat(3, 1fr)"
                gridTemplateRows="repeat(3, 1fr)"
              >
                <Box borderRight="1px dashed" borderBottom="1px dashed" borderColor="whiteAlpha.400" />
                <Box borderRight="1px dashed" borderBottom="1px dashed" borderColor="whiteAlpha.400" />
                <Box borderBottom="1px dashed" borderColor="whiteAlpha.400" />
                <Box borderRight="1px dashed" borderBottom="1px dashed" borderColor="whiteAlpha.400" />
                <Box borderRight="1px dashed" borderBottom="1px dashed" borderColor="whiteAlpha.400" />
                <Box borderBottom="1px dashed" borderColor="whiteAlpha.400" />
                <Box borderRight="1px dashed" borderColor="whiteAlpha.400" />
                <Box borderRight="1px dashed" borderColor="whiteAlpha.400" />
                <Box />
              </Box>

              {/* 4 Corner Accent Brackets */}
              <Box position="absolute" top="8px" left="8px" w="20px" h="20px" borderTop="3px solid #3b82f6" borderLeft="3px solid #3b82f6" pointerEvents="none" />
              <Box position="absolute" top="8px" right="8px" w="20px" h="20px" borderTop="3px solid #3b82f6" borderRight="3px solid #3b82f6" pointerEvents="none" />
              <Box position="absolute" bottom="8px" left="8px" w="20px" h="20px" borderBottom="3px solid #3b82f6" borderLeft="3px solid #3b82f6" pointerEvents="none" />
              <Box position="absolute" bottom="8px" right="8px" w="20px" h="20px" borderBottom="3px solid #3b82f6" borderRight="3px solid #3b82f6" pointerEvents="none" />
            </Box>

            {/* Zoom Controls */}
            <VStack spacing={2} w="100%" mt={4}>
              <Flex justify="space-between" align="center" w="100%" px={2}>
                <Text fontSize="xs" fontWeight="bold" color="gray.300">Zoom / Scale</Text>
                <HStack spacing={2}>
                  <Badge colorScheme="blue" fontSize="xs" px={2} borderRadius="md">
                    {cropZoom.toFixed(1)}x
                  </Badge>
                  <Button
                    size="xs"
                    variant="ghost"
                    color="gray.400"
                    _hover={{ color: 'white', bg: 'whiteAlpha.200' }}
                    onClick={() => {
                      setCropZoom(1.0);
                      setCropOffset({ x: 0, y: 0 });
                    }}
                  >
                    Reset
                  </Button>
                </HStack>
              </Flex>

              <HStack w="100%" spacing={3} px={2}>
                <IconButton
                  size="xs"
                  icon={<MinusIcon />}
                  aria-label="Zoom Out"
                  isDisabled={cropZoom <= 1.0}
                  onClick={() => handleZoomChange(Math.max(1.0, parseFloat((cropZoom - 0.2).toFixed(2))))}
                />
                <Slider
                  flex={1}
                  value={cropZoom}
                  min={1.0}
                  max={4.0}
                  step={0.05}
                  onChange={handleZoomChange}
                  colorScheme="blue"
                >
                  <SliderTrack bg="gray.700" h="4px">
                    <SliderFilledTrack bg="#2563EB" />
                  </SliderTrack>
                  <SliderThumb boxSize={4} bg="white" />
                </Slider>
                <IconButton
                  size="xs"
                  icon={<AddIcon />}
                  aria-label="Zoom In"
                  isDisabled={cropZoom >= 4.0}
                  onClick={() => handleZoomChange(Math.min(4.0, parseFloat((cropZoom + 0.2).toFixed(2))))}
                />
              </HStack>

              <Text fontSize="11px" color="gray.400" pt={1}>
                Drag to pan • Use slider or scroll wheel to zoom
              </Text>
            </VStack>
          </ModalBody>

          <ModalFooter bg="gray.50" borderTop="1px solid" borderColor="gray.200" justify="space-between">
            <Button variant="ghost" size="sm" onClick={handleSkipCrop}>
              Skip (Use Full Image)
            </Button>
            <HStack spacing={2}>
              <Button variant="outline" size="sm" onClick={() => setIsCropModalOpen(false)}>
                Cancel
              </Button>
              <Button
                colorScheme="blue"
                size="sm"
                onClick={handleApplyCrop}
                leftIcon={<CheckIcon />}
              >
                Apply Crop
              </Button>
            </HStack>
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
