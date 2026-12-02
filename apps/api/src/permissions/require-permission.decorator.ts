import "reflect-metadata";
import { SetMetadata } from "@nestjs/common";

export const REQUIRED_PERMISSION_KEY = "act.requiredPermission";

export function RequirePermission(permissionKey: string): MethodDecorator & ClassDecorator {
  return ((target: object, propertyKey?: string | symbol, descriptor?: PropertyDescriptor) => {
    const metadataTarget = descriptor ? descriptor.value : target;
    if (Reflect.getMetadata(REQUIRED_PERMISSION_KEY, metadataTarget) !== undefined) {
      throw new Error("RequirePermission is already declared on this target");
    }
    if (descriptor && propertyKey !== undefined) {
      SetMetadata(REQUIRED_PERMISSION_KEY, permissionKey)(target, propertyKey, descriptor);
      return descriptor;
    }
    Reflect.defineMetadata(REQUIRED_PERMISSION_KEY, permissionKey, target);
    return target;
  }) as MethodDecorator & ClassDecorator;
}
