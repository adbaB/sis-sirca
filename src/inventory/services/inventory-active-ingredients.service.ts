import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  EntityAlreadyExistsException,
  InvalidDomainOperationException,
} from '../../common/exceptions';
import { CreateActiveIngredientDto } from '../dto/active-ingredient.dto';
import { InventoryActiveIngredient } from '../entities/inventory-active-ingredient.entity';
import { findSimilarIngredients } from '../helpers/inventory-conversion.helper';
import { sanitizeActiveIngredients } from '../helpers/inventory-domain.helper';
import { normalizeSearchToken } from '../helpers/inventory-search.helper';

@Injectable()
export class InventoryActiveIngredientsService {
  constructor(
    @InjectRepository(InventoryActiveIngredient)
    private readonly ingredientRepo: Repository<InventoryActiveIngredient>,
  ) {}

  async findAll(search?: string): Promise<InventoryActiveIngredient[]> {
    const all = await this.ingredientRepo.find({
      where: { isActive: true },
      order: { name: 'ASC' },
    });

    if (!search || !search.trim()) {
      return all;
    }

    const lookup = findSimilarIngredients(search, all);
    const matchedIds = new Set(lookup.matches.map((m) => m.item.id));
    return all.filter((item) => matchedIds.has(item.id));
  }

  async create(dto: CreateActiveIngredientDto): Promise<InventoryActiveIngredient> {
    const cleanedName = dto.name.replace(/\s+/g, ' ').trim();
    const normalizedName = normalizeSearchToken(cleanedName);
    const allIngredients = await this.ingredientRepo.find();
    const cleanedAliases = sanitizeActiveIngredients(dto.aliases).map(normalizeSearchToken);

    const exactRecord = allIngredients.find((item) => item.normalizedName === normalizedName);
    if (exactRecord) {
      if (exactRecord.isActive) {
        throw new EntityAlreadyExistsException('InventoryActiveIngredient', exactRecord.name);
      }
      exactRecord.name = cleanedName;
      exactRecord.isActive = true;
      exactRecord.aliases = cleanedAliases;
      exactRecord.therapeuticGroup = dto.therapeuticGroup ?? null;
      return this.ingredientRepo.save(exactRecord);
    }

    const activeIngredients = allIngredients.filter((item) => item.isActive);
    const lookup = findSimilarIngredients(cleanedName, activeIngredients, 0.74);
    if (lookup.isExactMatch && lookup.exactItem) {
      throw new EntityAlreadyExistsException('InventoryActiveIngredient', lookup.exactItem.name);
    }

    if (lookup.bestFuzzySuggestion && !dto.forceCreate) {
      throw new InvalidDomainOperationException(
        `Posible error ortográfico: ¿Quisiste decir "${lookup.bestFuzzySuggestion.item.name}"? Selecciónalo del catálogo o confirma la creación.`,
        undefined,
        {
          suggestion: lookup.bestFuzzySuggestion.item,
          similarity: lookup.bestFuzzySuggestion.similarity,
        },
      );
    }

    const entity = this.ingredientRepo.create({
      name: cleanedName,
      normalizedName,
      aliases: cleanedAliases,
      therapeuticGroup: dto.therapeuticGroup ?? null,
      isActive: true,
    });

    return this.ingredientRepo.save(entity);
  }
}
