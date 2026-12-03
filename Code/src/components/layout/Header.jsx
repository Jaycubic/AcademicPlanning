// src/components/layout/Header.jsx
import { useState, useEffect } from 'react'
import {
  Box,
  Flex,
  IconButton,
  Menu,
  MenuButton,
  MenuList,
  MenuItem,
  Text,
  HStack,
  useColorMode,
  useColorModeValue,
  Tooltip,
  Popover,
  PopoverTrigger,
  PopoverContent,
  PopoverHeader,
  PopoverBody,
  PopoverArrow,
  Stack,
  Circle,
  Icon,
  Portal,
  Skeleton,
  Modal,
  ModalOverlay,
  ModalContent,
  ModalHeader,
  ModalFooter,
  ModalBody,
  ModalCloseButton,
  Button,
  FormControl,
  FormLabel,
  Input,
  useToast,
  useDisclosure,
} from '@chakra-ui/react'
import { BellIcon, MoonIcon, SunIcon, UserIcon, ArrowLeftOnRectangleIcon, KeyIcon } from '@heroicons/react/24/outline'
import { useNavigate } from 'react-router-dom'
import { authService } from '../../services/authService'
import { userService } from '../../services/userService'
import notificationService from '../../services/notificationService'
import AuthenticatorSetupModal from '../auth/AuthenticatorSetupModal'

function Header() {
  const cmv1 = useColorModeValue('linear-gradient(135deg, #1e40af 0%, #2563eb 100%, #38bdf8 50%)', 'linear(to-b, purple.700, pink.500)'); // hoisted: Rules of Hooks
  const cmv2 = useColorModeValue('linear-gradient(135deg, #3b82f6 0%, #1e3a8a 100%)', 'linear(to-b, pink.500, purple.700)'); // hoisted: Rules of Hooks
  const cmv3 = useColorModeValue('linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)', 'white'); // hoisted: Rules of Hooks
  const cmv4 = useColorModeValue('linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)', 'whiteAlpha.700'); // hoisted: Rules of Hooks
  const cmv5 = useColorModeValue("gray.800", "white"); // hoisted: Rules of Hooks
  const cmv6 = useColorModeValue("gray.600", "whiteAlpha.800"); // hoisted: Rules of Hooks
  const cmv7 = useColorModeValue('blue.50', 'whiteAlpha.100'); // hoisted: Rules of Hooks
  const cmv8 = useColorModeValue('blue.500', 'blue.300'); // hoisted: Rules of Hooks
  const cmv9 = useColorModeValue('red.50', 'red.900'); // hoisted: Rules of Hooks
  const cmv10 = useColorModeValue('red.50', 'whiteAlpha.100'); // hoisted: Rules of Hooks
  const cmv11 = useColorModeValue('red.500', 'red.300'); // hoisted: Rules of Hooks
  const cmv12 = useColorModeValue('white', 'gray.800'); // hoisted: Rules of Hooks
  const navigate = useNavigate()
  const user = authService.getCurrentUser()
  const { colorMode, toggleColorMode } = useColorMode()

  const rightContainerBg = useColorModeValue(
    'linear-gradient(135deg, rgba(30, 58, 138, 0.2) 0%, rgba(59, 130, 246, 0.2) 100%)',
    'linear(to-b, rgba(126, 34, 206, 0.2) 0%, rgba(219, 39, 119, 0.2) 100%)'
  )
  const rightContainerBorder = useColorModeValue('blue.800', 'pink.600')
  const iconColor = useColorModeValue('white', 'white')
  const hoverBg = useColorModeValue(
    'linear(to-r, blue.300, blue.200)',
    'linear(to-r, purple.500, pink.300)'
  )

  const notificationBg = useColorModeValue('whiteAlpha.900', 'gray.800')
  const unreadBg = useColorModeValue('blue.50', 'gray.700')
  const hoverBgColor = useColorModeValue('blue.100', 'gray.700')

  const menuBg = useColorModeValue('white', 'gray.800')
  const menuBorderColor = useColorModeValue('gray.200', 'gray.700')
  const menuItemBg = useColorModeValue('white', 'gray.800')
  const menuItemHoverBg = useColorModeValue('gray.50', 'gray.700')
  const menuTextColor = useColorModeValue('gray.700', 'gray.200')
  const iconBg = useColorModeValue('blue.50', 'whiteAlpha.100')
  const markAllColor = useColorModeValue('blue.500', 'purple.500')

  const [isLoading, setIsLoading] = useState(true);
  const [notifications, setNotifications] = useState([])

  // Password Update Modal State
  const { isOpen: isPasswordModalOpen, onOpen: onPasswordModalOpen, onClose: onPasswordModalClose } = useDisclosure();
  const [passwordData, setPasswordData] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: ''
  });
  const [isPasswordSubmitting, setIsPasswordSubmitting] = useState(false);
  const [isAuthenticatorOpen, setAuthenticatorOpen] = useState(false);
  const toast = useToast();

  const handlePasswordChange = (e) => {
    const { name, value } = e.target;
    setPasswordData(prev => ({ ...prev, [name]: value }));
  };

  const handlePasswordUpdateSubmit = async () => {
    // Validation
    if (!passwordData.currentPassword || !passwordData.newPassword || !passwordData.confirmPassword) {
      toast({ title: 'Error', description: 'All fields are required', status: 'error', duration: 3000 });
      return;
    }
    if (passwordData.newPassword.length < 8) {
      toast({ title: 'Error', description: 'New password must be at least 8 characters', status: 'error', duration: 3000 });
      return;
    }
    if (passwordData.newPassword !== passwordData.confirmPassword) {
      toast({ title: 'Error', description: 'New passwords do not match', status: 'error', duration: 3000 });
      return;
    }

    setIsPasswordSubmitting(true);
    try {
      await userService.updateMyPassword(passwordData.currentPassword, passwordData.newPassword);
      toast({ title: 'Success', description: 'Password updated successfully', status: 'success', duration: 3000 });
      onPasswordModalClose();
      setPasswordData({ currentPassword: '', newPassword: '', confirmPassword: '' });
    } catch (error) {
      toast({
        title: 'Error',
        description: error.response?.data?.message || 'Failed to update password',
        status: 'error',
        duration: 3000
      });
    } finally {
      setIsPasswordSubmitting(false);
    }
  };

  const fetchNotifications = async () => {
    try {
      const data = await notificationService.getNotifications();
      setNotifications(data);
    } catch (error) {
      console.error('Error fetching notifications:', error);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchNotifications();
      setIsLoading(false);
    }, 1000);
    return () => clearTimeout(timer);
  }, []);

  if (isLoading) {
    return (
      <Box bg="transparent" px={{ base: 3, md: 4, lg: 6 }} py={{ base: 2, md: 3 }}>
        <Flex
          h={{ base: 14, md: 16 }}
          alignItems="center"
          justifyContent="space-between"
          maxW="container.xl"
          mx="auto"
        >
          <Box>
            <Skeleton height="24px" width="120px" mb={1} />
            <Skeleton height="16px" width="200px" />
          </Box>
          <HStack spacing={3}>
            <Skeleton height="40px" width="40px" borderRadius="full" />
            <Skeleton height="40px" width="40px" borderRadius="full" />
            <Skeleton height="40px" width="40px" borderRadius="full" />
          </HStack>
        </Flex>
      </Box>
    );
  }

  const handleLogout = () => {
    authService.logout()
    navigate('/login')
  }

  const unreadCount = notifications.filter(n => !n.isRead).length

  const handleNotificationClick = async (id) => {
    try {
      await notificationService.markNotificationAsRead(id);
      setNotifications(prev => prev.map(n => n.id === id ? { ...n, isRead: true } : n));
    } catch (error) {
      console.error('Error marking notification as read:', error);
    }
  };

  const markAllAsRead = async () => {
    try {
      const activityIds = notifications.map(n => n.id);
      await notificationService.markAllAsRead(activityIds);
      setNotifications(prev => prev.map(n => ({ ...n, isRead: true })));
    } catch (error) {
      console.error('Error marking all as read:', error);
    }
  };

  const clearNotifications = async () => {
    try {
      const activityIds = notifications.map(n => n.id);
      await notificationService.clearAll(activityIds);
      setNotifications([]);
    } catch (error) {
      console.error('Error clearing notifications:', error);
    }
  };

  const endlessRiverGradient = cmv1;

  const endlessRiverHoverGradient = cmv2;

  const titleGradient = cmv3;

  const subtitleColor = cmv4;

  return (
    <Box bg="transparent" px={{ base: 3, md: 4, lg: 6 }} py={{ base: 1, md: 1.5 }}>
      <Flex
        h={{ base: 10, md: 12 }}
        alignItems="center"
        justifyContent="space-between"
        maxW="container.xl"
        mx="auto"
      >
        <Box>
          <Text
            fontSize={{ base: "md", md: "lg" }}
            fontWeight="bold"
            color={cmv5}
            lineHeight="1"
          >
            FLAME AMS
          </Text>
          <Text
            fontSize={{ base: "9px", md: "11px" }}
            fontWeight="medium"
            color={cmv6}
            mt={0}
          >
            Web-based Academic Management System
          </Text>
        </Box>
        <Box
          bgGradient={endlessRiverGradient}
          _hover={{ bgGradient: endlessRiverHoverGradient }}
          backdropFilter="blur(20px)"
          border="1px solid"
          borderColor={rightContainerBorder}
          borderRadius="full"
          px={{ base: 1.5, md: 2 }}
          py={1}
          boxShadow="sm"
        >
          <HStack spacing={{ base: 1, md: 2 }}>
            <Tooltip label={`Switch to ${colorMode === 'light' ? 'dark' : 'light'} mode`}>
              <IconButton
                size="xs"
                variant="ghost"
                bg="transparent"
                icon={colorMode === 'light' ? <MoonIcon className="h-3.5 w-3.5" /> : <SunIcon className="h-3.5 w-3.5" />}
                onClick={toggleColorMode}
                aria-label="Toggle color mode"
                color={iconColor}
                _hover={{ bg: hoverBg }}
              />
            </Tooltip>

            <Menu>
              <MenuButton
                as={Flex}
                align="center"
                cursor="pointer"
                bg="transparent"
                p={1}
                rounded="full"
                _hover={{ bg: hoverBg }}
                transition="all 0.2s"
              >
                <Flex align="center">
                  <Box w="6" h="6" rounded="full" bg={hoverBg} display="flex" alignItems="center" justifyContent="center">
                    <Icon as={UserIcon} w="4" h="4" color={iconColor} />
                  </Box>
                  <Box ml={2} display={{ base: 'none', md: 'block' }}>
                    <Text fontSize="xs" fontWeight="bold" color="white" noOfLines={1} lineHeight="1">{user?.username}</Text>
                    <Text fontSize="10px" color="whiteAlpha.800" noOfLines={1}>{user?.email}</Text>
                  </Box>
                </Flex>
              </MenuButton>

              <Portal>
                <MenuList bg={menuBg} borderColor={menuBorderColor} shadow="lg" py={1} overflow="hidden" zIndex="9999">
                  {(user?.role === 'admin' || user?.role === 'SportsVisitingFaculty' || user?.role === 'SportsFaculty' || user?.role === 'SportsSuperAdmin' || user?.role === 'Visiting Faculty') && (
                    <MenuItem bg={menuItemBg} _hover={{ bg: menuItemHoverBg }} color={menuTextColor} px={3} py={2} fontSize="xs" fontWeight="medium" onClick={onPasswordModalOpen}>
                      <HStack spacing={2}>
                        <Box p={1.5} bg={cmv7} rounded="md" color={cmv8}><KeyIcon className="h-3.5 w-3.5" /></Box>
                        <Text>Password Update</Text>
                      </HStack>
                    </MenuItem>
                  )}

                  {user?.role === 'admin' && (
                    <MenuItem bg={menuItemBg} _hover={{ bg: menuItemHoverBg }} color={menuTextColor} px={3} py={2} fontSize="xs" fontWeight="medium" onClick={() => setAuthenticatorOpen(true)}>
                      <HStack spacing={2}>
                        <Box p={1.5} bg={cmv7} rounded="md" color={cmv8}><KeyIcon className="h-3.5 w-3.5" /></Box>
                        <Text>Authenticator App</Text>
                      </HStack>
                    </MenuItem>
                  )}

                  <MenuItem bg={menuItemBg} _hover={{ bg: cmv9, color: 'red.500' }} color={menuTextColor} px={3} py={2} fontSize="xs" fontWeight="medium" onClick={handleLogout}>
                    <HStack spacing={2}>
                      <Box p={1.5} bg={cmv10} rounded="md" color={cmv11}><ArrowLeftOnRectangleIcon className="h-3.5 w-3.5" /></Box>
                      <Text>Sign out</Text>
                    </HStack>
                  </MenuItem>
                </MenuList>
              </Portal>
            </Menu>
          </HStack>
        </Box>
      </Flex>

      {user?.role === 'admin' && (
        <AuthenticatorSetupModal isOpen={isAuthenticatorOpen} onClose={() => setAuthenticatorOpen(false)} />
      )}

      {/* Password Update Modal */}
      <Modal isOpen={isPasswordModalOpen} onClose={onPasswordModalClose} isCentered size="md">
        <ModalOverlay backdropFilter="blur(5px)" />
        <ModalContent bg={cmv12}>
          <ModalHeader>Update Password</ModalHeader>
          <ModalCloseButton />
          <ModalBody pb={6}>
            <Stack spacing={4}>
              <FormControl>
                <FormLabel>Current Password</FormLabel>
                <Input
                  name="currentPassword"
                  type="password"
                  value={passwordData.currentPassword}
                  onChange={handlePasswordChange}
                  placeholder="Enter current password"
                />
              </FormControl>
              <FormControl>
                <FormLabel>New Password</FormLabel>
                <Input
                  name="newPassword"
                  type="password"
                  value={passwordData.newPassword}
                  onChange={handlePasswordChange}
                  placeholder="Enter new password (min 8 chars)"
                />
              </FormControl>
              <FormControl>
                <FormLabel>Confirm New Password</FormLabel>
                <Input
                  name="confirmPassword"
                  type="password"
                  value={passwordData.confirmPassword}
                  onChange={handlePasswordChange}
                  placeholder="Confirm new password"
                />
              </FormControl>
            </Stack>
          </ModalBody>
          <ModalFooter>
            <Button onClick={onPasswordModalClose} mr={3} variant="ghost">Cancel</Button>
            <Button colorScheme="blue" onClick={handlePasswordUpdateSubmit} isLoading={isPasswordSubmitting}>
              Update Password
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </Box >
  )
}

export default Header
