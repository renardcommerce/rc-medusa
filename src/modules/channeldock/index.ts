import { Module } from "@medusajs/framework/utils"
import ChannelDockModuleService from "./service"

export const CHANNELDOCK_MODULE = "channeldock"

export default Module(CHANNELDOCK_MODULE, { service: ChannelDockModuleService })
